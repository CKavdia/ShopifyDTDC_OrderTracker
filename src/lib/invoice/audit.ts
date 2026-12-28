// GST anomaly audit for logged invoices. Pure and isomorphic — the ledger UI
// runs it client-side over each row's frozen line snapshot, the server uses
// the same function to guard the wholesale re-render. Every check is advisory:
// it lists what looks wrong so a human decides what to fix.
import Decimal from "decimal.js";
import { DEFAULT_GST } from "./config";
import { shippingGstRateForGoods } from "./calc";
import type { InvoiceLineSnapshot, InvoicePriceOverride } from "../data/types";

export type AuditIssueCode =
  | "SHIPPING_GST_RATE" // service line's GST rate disagrees with the slab rule (fixable by re-render)
  | "GOODS_SLAB" // goods line billed at the wrong slab for its per-piece taxable value
  | "LINE_TAX_MISMATCH" // line's taxable + heads != lineTotal, or heads != taxable x rate
  | "ROW_TOTAL_MISMATCH"; // snapshot sums disagree with the row's ledger amounts

export interface AuditIssue {
  code: AuditIssueCode;
  severity: "error" | "warning";
  message: string;
  lineIndex?: number; // index into lineItems; absent for row-level issues
  suggestedRate?: number; // SHIPPING_GST_RATE only — the rate the slab rule demands
  fixable: boolean; // true only for SHIPPING_GST_RATE
}

export interface AuditInput {
  type: "retail" | "wholesale" | "credit_note";
  taxableValue: number;
  cgst: number;
  sgst: number;
  igst: number;
  grandTotal: number;
  priceOverride?: InvoicePriceOverride | null;
  lineItems?: InvoiceLineSnapshot[];
}

const D = (v: Decimal.Value) => new Decimal(v);
const money = (d: Decimal) => d.toDecimalPlaces(2);
const rateOf = (l: InvoiceLineSnapshot) => D(l.rate).toDecimalPlaces(2).toNumber();

// Whole-rupee tolerance for row-level reconciliation — same slack the
// wholesale upload route accepts between the GST heads and the total, and
// enough to absorb the paise drift parsed seller PDFs carry.
const ROW_TOLERANCE = new Decimal(2);
// Paise tolerance for line/sum arithmetic (figures are printed at 2dp).
const PAISE = new Decimal(0.05);

// The GST rate a line's own amounts imply: total heads / taxable × 100,
// snapped to the nearest standard slab when it lands close to one. Sellers
// (and some old snapshots) print the per-head rate (2.5% for 5% intra-state),
// so the recorded `rate` field can't be trusted — the amounts can.
export function effectiveRate(l: InvoiceLineSnapshot): number {
  const taxable = D(l.taxableValue);
  const heads = D(l.cgst).plus(l.sgst).plus(l.igst);
  if (taxable.lte(0)) return l.rate;
  const eff = heads.dividedBy(taxable).times(100);
  let best = l.rate;
  let bestDist = new Decimal(1); // beyond ±1pp is not "close to" any slab
  for (const slab of [0, 5, 12, 18, 28]) {
    const dist = eff.minus(slab).abs();
    if (dist.lt(bestDist)) {
      bestDist = dist;
      best = slab;
    }
  }
  return best;
}

export function auditInvoice(inv: AuditInput): AuditIssue[] {
  if (inv.type === "credit_note") return [];
  const lines = inv.lineItems ?? [];

  const issues: AuditIssue[] = [];
  const push = (i: AuditIssue) => issues.push(i);

  // --- Row-level head reconciliation (always runs) --------------------------
  const rowHeads = D(inv.cgst).plus(inv.sgst).plus(inv.igst);
  const rowExpect = D(inv.grandTotal).minus(inv.taxableValue);
  if (rowHeads.minus(rowExpect).abs().gt(ROW_TOLERANCE)) {
    push({
      code: "ROW_TOTAL_MISMATCH",
      severity: "error",
      message: `Ledger tax ${fmt(rowHeads)} does not match Grand Total − Taxable Value (${fmt(rowExpect)}).`,
      fixable: false,
    });
  }

  // Without a frozen line snapshot only the row-level check can run.
  if (lines.length === 0) return issues;

  // --- Per-line arithmetic --------------------------------------------------
  lines.forEach((l, idx) => {
    const heads = D(l.cgst).plus(l.sgst).plus(l.igst);
    // (1) taxable + tax must equal the printed line total.
    if (D(l.taxableValue).plus(heads).minus(l.lineTotal).abs().gt(PAISE)) {
      push({
        code: "LINE_TAX_MISMATCH",
        severity: "error",
        message: `"${l.title}" taxable ${fmt(l.taxableValue)} + tax ${fmt(heads)} ≠ line total ${fmt(l.lineTotal)}.`,
        lineIndex: idx,
        fixable: false,
      });
      return;
    }
    // (2) the recorded rate must agree with what the amounts bill. Per-head
    // printing (2.5% = 5% intra-state) is normal — flag only when the
    // recorded rate and the effective rate disagree beyond rounding.
    const eff = effectiveRate(l);
    // Per-head printing is normal: 2.5% recorded for a 5% intra-state line
    // (and 9% for 18%) matches the amounts. Flag only when the recorded rate
    // is neither the effective rate nor its per-head half.
    if (
      D(l.rate).gt(0) &&
      Math.abs(rateOf(l) - eff) > 0.5 &&
      Math.abs(rateOf(l) - eff / 2) > 0.5
    ) {
      push({
        code: "LINE_TAX_MISMATCH",
        severity: "error",
        message: `"${l.title}" records ${l.rate}% GST but its amounts bill ${eff}%.`,
        lineIndex: idx,
        fixable: false,
      });
    }
  });

  // --- Row sums vs the ledger row ------------------------------------------
  const sumTaxable = lines.reduce((s, l) => s.plus(l.taxableValue), D(0));
  const sumHeads = lines.reduce((s, l) => s.plus(l.cgst).plus(l.sgst).plus(l.igst), D(0));
  const sumTotals = lines.reduce((s, l) => s.plus(l.lineTotal), D(0));
  if (sumTaxable.minus(inv.taxableValue).abs().gt(PAISE)) {
    push({
      code: "ROW_TOTAL_MISMATCH",
      severity: "error",
      message: `Line taxable values sum to ${fmt(sumTaxable)}, row says ${fmt(inv.taxableValue)}.`,
      fixable: false,
    });
  }
  if (sumHeads.minus(rowHeads).abs().gt(PAISE)) {
    push({
      code: "ROW_TOTAL_MISMATCH",
      severity: "error",
      message: `Line taxes sum to ${fmt(sumHeads)}, row says ${fmt(rowHeads)}.`,
      fixable: false,
    });
  }
  if (sumTotals.minus(inv.grandTotal).abs().gt(PAISE)) {
    // The seller's pre-round-off total (item-table "Total ... 7,388.29")
    // legitimately differs from the rounded grand total by the round-off
    // paise — same slack wholesale upload accepts.
    if (sumTotals.minus(inv.grandTotal).abs().gt(ROW_TOLERANCE)) {
      push({
        code: "ROW_TOTAL_MISMATCH",
        severity: "error",
        message: `Line totals sum to ${fmt(sumTotals)}, row says ${fmt(inv.grandTotal)}.`,
        fixable: false,
      });
    }
  }

  // --- Shipping / COD fee rate vs the slab rule ------------------------------
  // Bucket goods by their effective rate (amounts, not the recorded rate).
  const goods = lines.filter((l) => !l.service);
  const expected = shippingGstRateForGoods(
    goods.map((l) => ({ rate: D(effectiveRate(l)), taxableValue: D(l.taxableValue) }))
  );
  lines.forEach((l, idx) => {
    if (!l.service) return;
    if (effectiveRate(l) !== expected.toNumber()) {
      push({
        code: "SHIPPING_GST_RATE",
        severity: "warning",
        message: `Shipping "${l.title}" billed at ${l.rate}% — goods mix (${slabMix(goods)}) demands ${expected.toFixed(0)}%.`,
        lineIndex: idx,
        suggestedRate: expected.toNumber(),
        fixable: true,
      });
    }
  });

  // --- Goods slab classification --------------------------------------------
  if (!inv.priceOverride) {
    lines.forEach((l, idx) => {
      if (l.service) return;
      const eff = effectiveRate(l);
      if (eff === 0) return; // exempt goods
      const qty = D(l.qty);
      if (qty.lte(0)) return;
      const perPiece = D(l.taxableValue).dividedBy(qty);
      if (eff !== DEFAULT_GST.lowRate && eff !== DEFAULT_GST.highRate) {
        push({
          code: "GOODS_SLAB",
          severity: "warning",
          message: `"${l.title}" bills ${eff}% GST — the store only bills 5%/18%.`,
          lineIndex: idx,
          fixable: false,
        });
        return;
      }
      const expectedRate =
        perPiece.lte(D(DEFAULT_GST.thresholdPerPiece))
          ? DEFAULT_GST.lowRate
          : DEFAULT_GST.highRate;
      if (eff !== expectedRate) {
        push({
          code: "GOODS_SLAB",
          severity: "warning",
          message: `"${l.title}" bills ${eff}% — ₹${fmt(perPiece)}/piece should bill at ${expectedRate}%.`,
          lineIndex: idx,
          fixable: false,
        });
      }
    });
  }

  return issues;
}

// "₹X at 5%, ₹Y at 18%" — the goods-mix evidence behind the shipping rate.
function slabMix(goods: InvoiceLineSnapshot[]): string {
  const sumAt = (rate: number) =>
    goods
      .filter((l) => effectiveRate(l) === rate)
      .reduce((s, l) => s.plus(l.taxableValue), D(0));
  return `₹${fmt(sumAt(DEFAULT_GST.lowRate))} at 5%, ₹${fmt(sumAt(DEFAULT_GST.highRate))} at 18%`;
}

function fmt(v: Decimal.Value): string {
  return new Decimal(v).toDecimalPlaces(2).toFixed(2);
}
