import { NextRequest, NextResponse } from "next/server";
import JSZip from "jszip";
import { PDFDocument } from "pdf-lib";
import { prepareInvoiceItem } from "@/lib/invoice/generate.server";
import {
  renderMergedInvoicesWithPages,
  type MergedInvoiceItem,
} from "@/lib/invoice/render.server";
import { financialYear } from "@/lib/invoice/numbering";
import { data } from "@/lib/data";
import type { InvoiceRecord } from "@/lib/data/types";

// Puppeteer needs the Node.js runtime (not Edge).
export const runtime = "nodejs";

// Download EVERY invoice in the ledger as one ZIP: retail invoices re-rendered
// from Shopify (one Puppeteer pass, sliced per invoice), wholesale invoices
// fetched straight off their Notion row attachments. Cancelled rows are left
// out. PDFs are grouped into folders by calendar month or GST quarter of the
// invoice date, so the archive can feed a filing cycle as-is. Sequential
// processing (Notion/Shopify rate limits); a full financial year takes minutes.
export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);
    const g = searchParams.get("group");
    const group = g === "month" || g === "quarter" ? g : null;
    if (!group) {
      return NextResponse.json(
        { error: "group must be 'month' or 'quarter'." },
        { status: 400 }
      );
    }

    const invoices = await data.listInvoices();
    // Retail oldest-first: the merged Puppeteer render and the page slicing
    // both follow this order.
    const retail = invoices
      .filter(
        (inv) =>
          inv.type !== "wholesale" &&
          inv.status !== "Cancelled" &&
          inv.shopifyOrderId &&
          inv.invoiceNo
      )
      .sort(
        (a, b) =>
          new Date(a.invoiceDate).getTime() - new Date(b.invoiceDate).getTime()
      );
    const wholesale = invoices.filter(
      (inv) =>
        inv.type === "wholesale" &&
        inv.status !== "Cancelled" &&
        inv.invoiceNo
    );

    if (retail.length === 0 && wholesale.length === 0) {
      return NextResponse.json(
        { error: "No invoices in the ledger yet." },
        { status: 404 }
      );
    }

    // Current display flag — controls whether COD fee lines are included.
    const hideCodFee = await data.getInvoiceHideCodFee();

    const skipped: string[] = [];
    const items: MergedInvoiceItem[] = [];
    for (const inv of retail) {
      try {
        const { model, meta } = await prepareInvoiceItem(inv.shopifyOrderId, {
          invoiceDate: new Date(inv.invoiceDate),
          hideCodFee,
        });
        items.push({ model, meta });
      } catch (err) {
        skipped.push(
          `${inv.invoiceNo} — render data failed (${
            err instanceof Error ? err.message : String(err)
          })`
        );
      }
    }

    const zip = new JSZip();
    const usedNames = new Set<string>();

    const folderFor = (inv: InvoiceRecord): string => {
      const d = new Date(inv.invoiceDate);
      if (group === "month") {
        return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
      }
      // GST quarter: Apr-Jun = Q1 ... Jan-Mar = Q4 of the NEXT calendar year,
      // folded into the invoice's financial year label.
      const q = Math.floor(((d.getMonth() + 9) % 12) / 3) + 1;
      return `FY${financialYear(d)}-Q${q}`;
    };
    const zipName = (inv: InvoiceRecord): string => {
      const folder = folderFor(inv);
      const base = `${inv.invoiceNo.replace(/[\\/]/g, "-")} ${inv.customerName
        .replace(/[\\/:*?"<>|]/g, "")
        .trim()}`.trim();
      let name = `${base}.pdf`;
      for (let n = 2; usedNames.has(`${folder}/${name}`); n++) {
        name = `${base} (${n}).pdf`;
      }
      usedNames.add(`${folder}/${name}`);
      return name;
    };

    // Retail: render all surviving invoices in ONE Puppeteer pass, then slice
    // per invoice using the per-invoice page counts (same as the range export).
    let retailSrc: PDFDocument | null = null;
    let pageCounts: number[] = [];
    if (items.length > 0) {
      const rendered = await renderMergedInvoicesWithPages(items);
      retailSrc = await PDFDocument.load(rendered.pdf, {
        ignoreEncryption: true,
      });
      pageCounts = rendered.pageCounts;
    }
    let page = 0;
    for (let i = 0; i < items.length; i++) {
      const inv = retail[i];
      const count = pageCounts[i] ?? 1;
      const indices = Array.from({ length: count }, (_, k) => page + k);
      const per = await PDFDocument.create();
      (await per.copyPages(retailSrc!, indices)).forEach((p) => per.addPage(p));
      zip.file(`${folderFor(inv)}/${zipName(inv)}`, await per.save());
      page += count;
    }

    // Wholesale: fetch the stamped copy off the row (the seller's original
    // when ours isn't attached yet). One row failing never fails the ZIP.
    for (const inv of wholesale) {
      const url = inv.pdfUrl || inv.origPdfUrl;
      if (!url) {
        skipped.push(`${inv.invoiceNo} — no PDF attached to the row`);
        continue;
      }
      try {
        const res = await fetch(url);
        if (!res.ok) throw new Error(`status ${res.status}`);
        zip.file(
          `${folderFor(inv)}/${zipName(inv)}`,
          Buffer.from(await res.arrayBuffer())
        );
      } catch (err) {
        skipped.push(
          `${inv.invoiceNo} — PDF download failed (${
            err instanceof Error ? err.message : String(err)
          })`
        );
      }
    }

    if (Object.keys(zip.files).length === 0) {
      return NextResponse.json(
        { error: "No invoice PDFs could be collected.", skipped },
        { status: 404 }
      );
    }

    const buf = await zip.generateAsync({
      type: "nodebuffer",
      compression: "DEFLATE",
    });
    const fy = financialYear(new Date());
    return new NextResponse(new Uint8Array(buf), {
      status: 200,
      headers: {
        "Content-Type": "application/zip",
        "Content-Disposition": `attachment; filename="invoices-${fy}-${group}.zip"`,
        // Rows left out of the ZIP, for the UI to surface.
        ...(skipped.length > 0
          ? {
              "X-Skipped-Invoices": encodeURIComponent(skipped.join("; ")),
            }
          : {}),
        "Cache-Control": "no-store",
      },
    });
  } catch (err) {
    console.error("Download-all failed:", err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Download-all failed" },
      { status: 500 }
    );
  }
}
