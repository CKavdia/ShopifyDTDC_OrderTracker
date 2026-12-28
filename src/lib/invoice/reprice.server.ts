// Surgical shipping-GST reprice of a wholesale invoice's PDF. The seller's
// original document is kept exactly as issued — layout, fonts, every other
// figure — except the printed cells that the re-rated fee line moves: the fee
// row's taxable value / rate / tax amounts, every total built from the row's
// sums (item-table Total, GST Summary rows and totals, Taxable Amount / Total
// Tax panel), and the tax-amount-in-words line. Each cell is whited out and
// redrawn in place, the same overlay technique stamp.server.ts uses for the
// invoice number.
//
// Cells are located by pdfjs text items (user space, bottom-left origin — the
// same coordinates pdf-lib draws in), matched against the old figures the
// snapshot froze, never against hardcoded page positions.
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import path from "path";
import { pathToFileURL } from "url";
import { repriceReplacements, type ShippingReprice } from "./reprice";

let pdfjsMod: typeof import("pdfjs-dist/legacy/build/pdf.mjs") | null = null;
async function getPdfjs() {
  if (!pdfjsMod) {
    pdfjsMod = await import("pdfjs-dist/legacy/build/pdf.mjs");
    pdfjsMod.GlobalWorkerOptions.workerSrc = pathToFileURL(
      path.join(
        process.cwd(),
        "node_modules/pdfjs-dist/legacy/build/pdf.worker.mjs"
      )
    ).href;
  }
  return pdfjsMod;
}

interface Item {
  str: string;
  x: number;
  y: number; // baseline
  w: number;
  h: number; // font size in user space
  page: number; // 0-based
}

// "7,015.49" / "₹ 7,388.00" / "9.0%" / "-0.29" → number, else null.
function parseNum(s: string): number | null {
  const cleaned = s.replace(/[₹,\s%]/g, "");
  if (!/^[-+]?\d+(\.\d+)?$/.test(cleaned)) return null;
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : null;
}

const close = (a: number, b: number, tol = 0.02) => Math.abs(a - b) < tol;

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export interface RepricePdfResult {
  bytes: Buffer;
  edits: number;
}

export async function repriceShippingInPdf(
  pdf: Buffer,
  r: ShippingReprice,
  anchor: { title: string; hsn: string }
): Promise<RepricePdfResult> {
  const pdfjs = await getPdfjs();
  const doc = await pdfjs.getDocument({ data: new Uint8Array(pdf) }).promise;

  const items: Item[] = [];
  for (let p = 1; p <= doc.numPages; p++) {
    const page = await doc.getPage(p);
    page.getViewport({ scale: 1 });
    const tc = await page.getTextContent();
    for (const it of tc.items as Array<{
      str: string;
      transform: number[];
      width: number;
      height: number;
    }>) {
      const str = it.str.trim();
      if (!str) continue;
      items.push({
        str,
        x: it.transform[4],
        y: it.transform[5],
        w: it.width,
        h: it.height,
        page: p - 1,
      });
    }
  }

  // --- Locate the fee row ----------------------------------------------------
  const titleRe = new RegExp(escapeRegExp(anchor.title).replace(/\s+/g, "\\s+"), "i");
  const titleItem =
    items.find((it) => titleRe.test(it.str)) ??
    items.find((it) => /shipping|forwarding/i.test(it.str));
  if (!titleItem) {
    throw new Error(
      "Could not locate the shipping/COD fee line in the PDF — nothing repriced."
    );
  }

  // --- Collect target cells --------------------------------------------------
  interface Edit extends Item {
    newText: string;
    align: "right" | "left";
  }
  const edits: Edit[] = [];
  const edited = new Set<Item>();

  const addEdit = (it: Item, newText: string, align: "right" | "left" = "right") => {
    if (edited.has(it)) return;
    edited.add(it);
    edits.push({ ...it, newText, align });
  };

  // Format a replacement preserving the old text's style: decimal places and
  // thousands separators.
  const formatLike = (oldStr: string, value: number): string => {
    const dot = oldStr.indexOf(".");
    const dp = dot === -1 ? 0 : oldStr.length - dot - 1;
    const fixed = value.toFixed(dp);
    return oldStr.includes(",") ? inGroup(fixed) : fixed;
  };
  // Indian grouping: last 3 digits, then pairs.
  const inGroup = (s: string): string => {
    const [int, frac] = s.split(".");
    const sign = int.startsWith("-") ? "-" : "";
    const digits = sign ? int.slice(1) : int;
    if (digits.length <= 3) return s;
    const head = digits.slice(0, -3);
    const tail = digits.slice(-3);
    const grouped = head.replace(/\B(?=(\d{2})+(?!\d))/g, ",") + "," + tail;
    return `${sign}${grouped}${frac ? "." + frac : ""}`;
  };

  // (1) Global money replacements — the fee's old taxable/head and every total
  // built from the row's sums are distinctive values (the fee row, GST
  // Summary, Taxable Amount / Total Tax panel). Rates are NOT replaced here:
  // goods rows print the same rate figures, so those are band-restricted.
  const replacements = repriceReplacements(r);
  for (const it of items) {
    const n = parseNum(it.str);
    if (n === null) continue;
    for (const rep of replacements) {
      if (close(n, rep.old)) {
        addEdit(it, formatLike(it.str, rep.new));
        break;
      }
    }
  }

  // (2) Rate cells, band-restricted: the fee row itself and the fee's GST
  // Summary row. Old printed rate = oldPerHeadRate ("9.00" in the row,
  // "9.0%" in the summary).
  const band = (it: Item, y: number) => it.page === titleItem.page && Math.abs(it.y - y) <= 4;
  const rateReplaces = (it: Item): boolean => {
    const n = parseNum(it.str);
    if (n === null || !close(n, r.oldPerHeadRate, 0.06)) return false;
    const newText = it.str.includes("%")
      ? `${r.newPerHeadRate.toFixed(1)}%`
      : r.newPerHeadRate.toFixed(2);
    addEdit(it, newText);
    return true;
  };
  // Fee row: every un-edited numeric cell on the title's baseline.
  for (const it of items) {
    if (band(it, titleItem.y) && parseNum(it.str) !== null) rateReplaces(it);
  }
  // GST Summary fee row: locate it by the fee's taxable value printed in the
  // summary's left half — the snapshot's HSN can disagree with what the
  // seller's PDF prints, so the HSN is not a reliable anchor. The item
  // table's own fee row sits on the title baseline (excluded by y) and its
  // taxable column sits far right (excluded by x).
  const summaryAnchor = items.find(
    (it) =>
      it.y < titleItem.y - 4 &&
      it.x < 250 &&
      close(parseNum(it.str) ?? NaN, r.oldServiceTaxable)
  );
  if (summaryAnchor) {
    for (const it of items) {
      if (band(it, summaryAnchor.y) && parseNum(it.str) !== null) rateReplaces(it);
    }
  }

  // (3) Total Tax panel value (row heads ×2 — not covered by per-head pairs).
  for (const label of items.filter((it) => it.str === "Total Tax")) {
    for (const it of items) {
      if (it.page !== label.page || Math.abs(it.y - label.y) > 4) continue;
      if (it.x <= label.x) continue;
      const n = parseNum(it.str);
      if (n !== null && close(n, r.oldTotalTax)) {
        addEdit(it, formatLike(it.str, r.newTotalTax));
      }
    }
  }

  // (4) Tax amount in words — left-aligned text line beside the label.
  for (const label of items.filter((it) => /^Tax Amount \(in words\)/.test(it.str))) {
    const candidates = items.filter(
      (it) =>
        it.page === label.page &&
        Math.abs(it.y - label.y) <= 4 &&
        it.x > label.x &&
        parseNum(it.str) === null
    );
    const words = candidates.sort((a, b) => b.w - a.w)[0];
    if (words) addEdit(words, r.taxWords, "left");
  }

  const relevant = edits.filter((e) => e.newText !== e.str);
  if (relevant.length === 0) {
    throw new Error("No printed cells matched the old figures — nothing repriced.");
  }

  // --- Draw ------------------------------------------------------------------
  const out = await PDFDocument.load(pdf, { ignoreEncryption: true });
  const font = await out.embedFont(StandardFonts.Helvetica);
  const pages = out.getPages();

  for (const e of relevant) {
    const page = pages[e.page];
    if (!page) continue;
    let size = e.h;
    let newWidth = font.widthOfTextAtSize(e.newText, size);
    // Right-aligned cells may only grow a little before hitting the next
    // column; the words line may only grow a little before the label.
    const slack = e.align === "right" ? 14 : 30;
    if (newWidth > e.w + slack) {
      size = (size * (e.w + slack)) / newWidth;
      newWidth = font.widthOfTextAtSize(e.newText, size);
    }
    const oldWidth = Math.max(e.w, font.widthOfTextAtSize(e.str, size));
    page.drawRectangle({
      x: e.x - 1,
      y: e.y - size * 0.25,
      width: oldWidth + 2,
      height: size * 1.4,
      color: rgb(1, 1, 1),
    });
    page.drawText(e.newText, {
      x: e.align === "right" ? e.x + e.w - newWidth : e.x,
      y: e.y,
      size,
      font,
      color: rgb(0, 0, 0),
    });
  }

  return { bytes: Buffer.from(await out.save()), edits: relevant.length };
}
