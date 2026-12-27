import { NextRequest, NextResponse } from "next/server";
import { PDFDocument } from "pdf-lib";
import { getPaidOrdersInRange } from "@/lib/shopify";
import { buildOrderCreditNotes, snapshotFromModel } from "@/lib/invoice/generate.server";
import {
  renderMergedInvoicesWithPages,
  type MergedInvoiceItem,
  type InvoiceMeta,
} from "@/lib/invoice/render.server";
import { data } from "@/lib/data";
import type { InvoiceLineSnapshot } from "@/lib/data/types";

// Puppeteer needs the Node.js runtime (not Edge).
export const runtime = "nodejs";

// Store timezone (India). Boundaries are interpreted in IST so a day covers the
// full local calendar day.
const TZ_OFFSET = "+05:30";
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
// Store launch date — the earliest order any export needs to look back at.
const ORDER_SCAN_FROM = "2020-01-01";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
// Tally-style date for the "Against Invoice ..." reference line.
function tallyDate(iso: string): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return `${String(d.getDate()).padStart(2, "0")}-${MONTHS[d.getMonth()]}-${String(
    d.getFullYear()
  ).slice(2)}`;
}

// Download every credit note whose return/refund event closed in [start, end]
// as one merged PDF, minting UN-CN numbers for any not yet issued. A credit
// note reverses an issued invoice (goods returned / refund recorded), so an
// order with no issued invoice is skipped and reported, never silently
// credited. Existing notes re-render with their stored number and date.
export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);
    const start = searchParams.get("start") || "";
    const end = searchParams.get("end") || "";

    if (!DATE_RE.test(start) || !DATE_RE.test(end)) {
      return NextResponse.json(
        { error: "start and end must be YYYY-MM-DD dates." },
        { status: 400 }
      );
    }
    if (start > end) {
      return NextResponse.json(
        { error: "start date must be on or before end date." },
        { status: 400 }
      );
    }

    const startISO = `${start}T00:00:00${TZ_OFFSET}`;
    const endISO = `${end}T23:59:59${TZ_OFFSET}`;

    // Returns can leave financial_status "paid" (store credit) or move it to
    // "partially_refunded"/"refunded" — all three can carry credit events.
    // Orders are scanned from the store epoch, not from `start`: a return
    // closing this month can belong to an order created months earlier, and
    // the range filters the credit events themselves, not order creation.
    const orders = await getPaidOrdersInRange(
      `${ORDER_SCAN_FROM}T00:00:00${TZ_OFFSET}`,
      endISO,
      "paid,partially_paid,partially_refunded,refunded"
    );

    const hideCodFee = await data.getInvoiceHideCodFee();
    const ledger = await data.listInvoices();

    // Original invoice per order (the note must reference it, and can only
    // credit what that invoice billed) and every existing credit note row,
    // keyed by its return/refund event key.
    const origByOrderId = new Map<
      string,
      { invoiceNo: string; invoiceDate: string; lineItems?: InvoiceLineSnapshot[] }
    >();
    const cnByKey = new Map<string, { invoiceNo: string; invoiceDate: string }>();
    for (const inv of ledger) {
      if (inv.type === "credit_note") {
        if (inv.cnKey) cnByKey.set(inv.cnKey, { invoiceNo: inv.invoiceNo, invoiceDate: inv.invoiceDate });
      } else if (!origByOrderId.has(inv.shopifyOrderId)) {
        origByOrderId.set(inv.shopifyOrderId, {
          invoiceNo: inv.invoiceNo,
          invoiceDate: inv.invoiceDate,
          lineItems: inv.lineItems || undefined,
        });
      }
    }

    const items: MergedInvoiceItem[] = [];
    const skipped: string[] = [];

    for (const order of orders) {
      const shopifyOrderId = String(order.id);
      const orig = origByOrderId.get(shopifyOrderId);

      let builds;
      try {
        builds = await buildOrderCreditNotes(shopifyOrderId, {
          hideCodFee,
          invoicedLines: orig?.lineItems,
        });
      } catch (err) {
        skipped.push(
          `${order.name} — build failed (${
            err instanceof Error ? err.message : String(err)
          })`
        );
        continue;
      }

      for (const build of builds) {
        // The note belongs to the period its return closed / refund recorded.
        const eventDay = build.date.toISOString().slice(0, 10);
        if (eventDay < start || eventDay > end) continue;

        if (!orig || !orig.invoiceNo) {
          skipped.push(
            `${order.name} (${eventDay}) — no issued invoice to credit against`
          );
          continue;
        }

        const existing = cnByKey.get(build.key);
        let invoiceNo: string;
        let invoiceDate: Date;
        if (existing) {
          invoiceNo = existing.invoiceNo;
          invoiceDate = new Date(existing.invoiceDate);
        } else {
          const minted = await data.getOrCreateCreditNote({
            shopifyOrderId,
            orderNumber: order.name || "",
            customerName:
              [order.customer?.first_name, order.customer?.last_name]
                .filter(Boolean)
                .join(" ")
                .trim() || order.shipping_address?.address1 || "",
            invoiceDate: build.date.toISOString(),
            placeOfSupply: build.model.placeOfSupply,
            taxableValue: build.model.totals.taxableValue.toNumber(),
            cgst: build.model.totals.cgst.toNumber(),
            sgst: build.model.totals.sgst.toNumber(),
            igst: build.model.totals.igst.toNumber(),
            grandTotal: build.model.totals.grandTotal.toNumber(),
            cnKey: build.key,
            origInvoiceNo: orig.invoiceNo,
            origInvoiceDate: orig.invoiceDate.slice(0, 10),
            lineItems: snapshotFromModel(build.model),
          });
          invoiceNo = minted.invoiceNo;
          invoiceDate = build.date;
        }

        const meta: InvoiceMeta = {
          invoiceNo,
          invoiceDate,
          docTitle: "Tax Credit Note",
          reference: `Against Invoice ${orig.invoiceNo} dated ${tallyDate(orig.invoiceDate)}`,
          notes: build.reason,
        };
        items.push({ model: build.model, meta });
      }
    }

    if (items.length === 0) {
      return NextResponse.json(
        { error: "No credit notes found in this date range." },
        { status: 404 }
      );
    }

    // Series order in the merged PDF.
    items.sort((a, b) => a.meta.invoiceNo.localeCompare(b.meta.invoiceNo));

    const rendered = await renderMergedInvoicesWithPages(items);
    const filename = `credit-notes-${start}-to-${end}.pdf`;

    return new NextResponse(Buffer.from(rendered.pdf), {
      status: 200,
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `attachment; filename="${filename}"`,
        ...(skipped.length > 0
          ? {
              "X-Skipped-Invoices": encodeURIComponent(skipped.join("; ")),
            }
          : {}),
        "Cache-Control": "no-store",
      },
    });
  } catch (err) {
    console.error("Credit note export failed:", err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Credit note export failed" },
      { status: 500 }
    );
  }
}
