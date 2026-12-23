// Credit note math. A credit note reverses part (or all) of an issued invoice
// when goods come back or a refund is recorded — Sec 34, CGST Act. The note's
// lines are the ORIGINAL invoice's own lines scaled down by the credited
// quantity, so the note always ties to the invoice it references: same HSN,
// same unit price, same GST rate. All money math stays decimal-exact here;
// rounding to paise happens per line, exactly as calc.ts rounds invoice lines.
import Decimal from "decimal.js";
import { rupeesInWords, type InvoiceLine, type InvoiceModel } from "./calc";
import type { CreditNoteEventRaw } from "../shopify";
import type { InvoiceLineSnapshot } from "../data/types";

Decimal.set({ rounding: Decimal.ROUND_HALF_UP });

const D = (v: Decimal.Value | undefined | null) => new Decimal(v || 0);
const paise = (d: Decimal) => d.toDecimalPlaces(2);

export interface CreditNoteEvent {
  key: string; // "return:<gid>" | "refund:<gid>"
  kind: "return" | "refund";
  date: Date;
  lineQty: Map<string, number>;
}

// Deduplicate raw events into one credit note per real-world credit. Goods
// covered by a CLOSED return must not bill again under the refund that
// recorded that same return — so a refund only earns its own note for
// quantities beyond every closed return (refund without a return, or a
// goodwill refund). Events come back sorted oldest-first.
export function dedupeCreditNoteEvents(
  raw: CreditNoteEventRaw[]
): CreditNoteEvent[] {
  const events: CreditNoteEvent[] = [];
  // Quantities already credited by closed returns, per line item.
  const closed = new Map<string, number>();

  for (const r of raw) {
    if (r.kind === "return") {
      const lineQty = new Map<string, number>();
      for (const { lineId, qty } of r.lineQty) {
        lineQty.set(lineId, (lineQty.get(lineId) ?? 0) + qty);
        closed.set(lineId, (closed.get(lineId) ?? 0) + qty);
      }
      if (r.date) {
        events.push({ key: r.key, kind: "return", date: new Date(r.date), lineQty });
      }
    }
  }

  for (const r of raw) {
    if (r.kind !== "refund" || !r.date) continue;
    const lineQty = new Map<string, number>();
    for (const { lineId, qty } of r.lineQty) {
      // Only what no closed return already credited.
      const extra = qty - (closed.get(lineId) ?? 0);
      if (extra > 0) lineQty.set(lineId, extra);
    }
    if (lineQty.size > 0) {
      events.push({ key: r.key, kind: "refund", date: new Date(r.date), lineQty });
    }
  }

  return events.sort((a, b) => a.date.getTime() - b.date.getTime());
}

export interface CreditNoteBuild {
  key: string;
  kind: "return" | "refund";
  date: Date;
  model: InvoiceModel;
  reason: string;
}

// Scale one original invoice line down to the credited fraction of itself.
// The fraction is exact (credited qty / ordered qty); every money field
// scales with it and rounds to paise at the end, so the note's line adds up
// to the note's totals by construction.
function scaleLine(l: InvoiceLine, f: Decimal): InvoiceLine {
  const s = (d: Decimal) => paise(D(d).times(f));
  const taxableValue = s(l.taxableValue);
  const cgst = s(l.cgst);
  const sgst = s(l.sgst);
  const igst = s(l.igst);
  return {
    ...l,
    qty: D(l.qty).times(f),
    grossPreTax: s(l.grossPreTax),
    discount: s(l.discount),
    discountInclTax: s(l.discountInclTax),
    taxableValue,
    cgst,
    sgst,
    igst,
    gst: cgst.plus(sgst).plus(igst),
    lineTotal: taxableValue.plus(cgst).plus(sgst).plus(igst),
  };
}

// Build one credit note model per event, from the as-issued invoice model.
// Service lines (shipping/COD, blank unit) never match a returned line id, so
// notes cover goods only — the store does not refund the COD fee on returns.
//
// `invoicedLines` (the issued invoice's ledger snapshot) caps what a note can
// credit: a refund event can cover a line REMOVED from the order before
// payment (customer cancels one of three COD items) — that line was never on
// the issued invoice, money never moved for it, and it must not be credited.
// Snapshots are matched on title+variant (the snapshot predates storing
// line-item ids); rows without a snapshot keep the uncapped behavior.
export function buildCreditNotes(
  original: InvoiceModel,
  events: CreditNoteEvent[],
  invoicedLines?: InvoiceLineSnapshot[]
): CreditNoteBuild[] {
  const byKey = new Map(original.lines.map((l) => [l.key, l]));
  const orderName = original.order.name || "";
  const out: CreditNoteBuild[] = [];

  // Creditable pool: quantity per title+variant that the issued invoice billed.
  const pool = new Map<string, number>();
  if (invoicedLines) {
    for (const s of invoicedLines) {
      if (s.service) continue;
      const k = `${s.title}||${s.variantTitle || ""}`;
      pool.set(k, (pool.get(k) ?? 0) + (s.qty || 0));
    }
  }

  for (const ev of events) {
    const lines: InvoiceLine[] = [];
    for (const [lineId, qty] of ev.lineQty) {
      const l = byKey.get(lineId);
      if (!l || qty <= 0 || l.qty.isZero()) continue;
      // Cap at what the issued invoice billed for this product.
      const k = `${l.title}||${l.variantTitle || ""}`;
      const available = pool.get(k) ?? 0;
      const creditable = invoicedLines ? Math.min(qty, available) : qty;
      if (creditable <= 0) continue;
      if (invoicedLines) pool.set(k, available - creditable);
      const f = D(creditable).div(l.qty);
      if (f.lessThanOrEqualTo(0)) continue;
      lines.push(scaleLine(l, f));
    }
    if (lines.length === 0) continue;

    const totals = {
      grossPreTax: paise(lines.reduce((a, l) => a.plus(l.grossPreTax), D(0))),
      discount: paise(lines.reduce((a, l) => a.plus(l.discount), D(0))),
      taxableValue: paise(lines.reduce((a, l) => a.plus(l.taxableValue), D(0))),
      cgst: paise(lines.reduce((a, l) => a.plus(l.cgst), D(0))),
      sgst: paise(lines.reduce((a, l) => a.plus(l.sgst), D(0))),
      igst: paise(lines.reduce((a, l) => a.plus(l.igst), D(0))),
      roundOff: D(0),
      grandTotal: D(0),
    };
    totals.grandTotal = paise(
      lines.reduce((a, l) => a.plus(l.lineTotal), D(0))
    );
    const totalGst = totals.cgst.plus(totals.sgst).plus(totals.igst);

    out.push({
      key: ev.key,
      kind: ev.kind,
      date: ev.date,
      reason:
        ev.kind === "return"
          ? `Goods returned against order ${orderName}`
          : `Refund against order ${orderName}`,
      model: {
        order: original.order,
        intraState: original.intraState,
        placeOfSupply: original.placeOfSupply,
        lines,
        totals: { ...totals, totalGst },
        amountInWords: rupeesInWords(totals.grandTotal),
      },
    });
  }

  return out;
}
