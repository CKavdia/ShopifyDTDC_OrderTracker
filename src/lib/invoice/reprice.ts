// Figures for the surgical shipping-GST reprice of a wholesale invoice.
// Pure and isomorphic: the rerender flow computes these from the row's frozen
// snapshot, then hands them to reprice.server.ts (which finds the printed
// cells in the seller's original PDF) and to the Notion row/snapshot patch.
//
// The fee's tax-inclusive total never moves, so the invoice's grand total and
// its amount-in-words stay exactly as the seller printed them — only the fee's
// taxable value and GST heads (and every printed total built from them) shift.
import Decimal from "decimal.js";
import { rupeesInWords } from "./calc";
import type { InvoiceLineSnapshot } from "../data/types";

const D = (v: Decimal.Value) => new Decimal(v);
const money = (d: Decimal) => d.toDecimalPlaces(2).toNumber();

export interface RepricedServiceLine {
  index: number; // index into the snapshot's lineItems
  rate: number; // new total GST rate (5 or 18)
  taxableValue: number;
  cgst: number;
  sgst: number;
  igst: number;
}

export interface ShippingReprice {
  intraState: boolean;
  // old printed values (what the seller's PDF shows for the fee line)
  oldServiceTaxable: number;
  oldServiceHead: number; // per-head tax the fee row prints (cgst intra / igst inter)
  oldPerHeadRate: number; // the rate figure the fee row prints (half the total, intra-state)
  // new fee-line figures
  newServiceTaxable: number;
  newServiceHead: number;
  newPerHeadRate: number;
  // row-level replacements (every printed total built from the row's sums)
  oldRowTaxable: number;
  newRowTaxable: number;
  oldCgst: number;
  newCgst: number;
  oldSgst: number;
  newSgst: number;
  oldIgst: number;
  newIgst: number;
  oldTotalTax: number;
  newTotalTax: number;
  taxWords: string; // replacement for the "Tax Amount (in words)" line
  lines: RepricedServiceLine[]; // per-service-line new figures (snapshot update)
}

export function computeShippingReprice(
  row: { taxableValue: number; cgst: number; sgst: number; igst: number },
  lineItems: InvoiceLineSnapshot[],
  suggestedRate: number
): ShippingReprice {
  const services = lineItems
    .map((l, index) => ({ l, index }))
    .filter(({ l }) => l.service);
  if (services.length === 0) throw new Error("No shipping/COD fee line in the snapshot.");

  // Intra vs inter follows the snapshot's own evidence, same as wholesale
  // re-derivation elsewhere: printed CGST/SGST halves mean intra-state.
  const intraState = services.some(({ l }) => l.cgst > 0 || l.sgst > 0);

  const lines: RepricedServiceLine[] = services.map(({ l, index }) => {
    // Same tax-inclusive total, re-split at the corrected rate: taxable =
    // total / (1 + rate/100), heads split per intra/inter evidence.
    const total = D(l.lineTotal);
    const rate = D(suggestedRate);
    const taxable = total.dividedBy(rate.dividedBy(100).plus(1));
    const tax = total.minus(taxable);
    const cgst = intraState ? tax.dividedBy(2) : new Decimal(0);
    const sgst = intraState ? tax.dividedBy(2) : new Decimal(0);
    const igst = intraState ? new Decimal(0) : tax;
    return {
      index,
      rate: suggestedRate,
      taxableValue: money(taxable),
      cgst: money(cgst),
      sgst: money(sgst),
      igst: money(igst),
    };
  });

  const sumOldTaxable = services.reduce((s, { l }) => s.plus(l.taxableValue), D(0));
  const sumNewTaxable = lines.reduce((s, n) => s.plus(n.taxableValue), D(0));
  const oldCgst = D(row.cgst);
  const oldSgst = D(row.sgst);
  const oldIgst = D(row.igst);
  const newCgst = oldCgst
    .minus(services.reduce((s, { l }) => s.plus(l.cgst), D(0)))
    .plus(lines.reduce((s, n) => s.plus(n.cgst), D(0)));
  const newSgst = oldSgst
    .minus(services.reduce((s, { l }) => s.plus(l.sgst), D(0)))
    .plus(lines.reduce((s, n) => s.plus(n.sgst), D(0)));
  const newIgst = oldIgst
    .minus(services.reduce((s, { l }) => s.plus(l.igst), D(0)))
    .plus(lines.reduce((s, n) => s.plus(n.igst), D(0)));

  // The fee row prints the per-head rate (9.00 for 18% intra-state) — derive
  // it from the line's own amounts, not the recorded rate field.
  const first = services[0].l;
  const oldTaxable = D(first.taxableValue);
  const oldHead = intraState ? D(first.cgst) : D(first.igst);
  const oldPerHeadRate = oldTaxable.gt(0)
    ? oldHead.dividedBy(oldTaxable).times(100)
    : D(first.rate);
  const newService = lines[0];
  const newHead = intraState ? newService.cgst : newService.igst;
  const newServiceTaxable = D(newService.taxableValue);
  const newPerHeadRate = newServiceTaxable.gt(0)
    ? D(newHead).dividedBy(newServiceTaxable).times(100)
    : D(suggestedRate);

  const newTotalTax = newCgst.plus(newSgst).plus(newIgst);

  // Tally prints the tax-words line with a lowercase "paise"; rupeesInWords
  // capitalises it. Everything else about the format already matches.
  const taxWords = rupeesInWords(money(newTotalTax)).replace(" Paise Only", " paise Only");

  return {
    intraState,
    oldServiceTaxable: money(oldTaxable),
    oldServiceHead: money(oldHead),
    oldPerHeadRate: oldPerHeadRate.toDecimalPlaces(2).toNumber(),
    newServiceTaxable: money(newServiceTaxable),
    newServiceHead: money(D(newHead)),
    newPerHeadRate: newPerHeadRate.toDecimalPlaces(2).toNumber(),
    oldRowTaxable: money(D(row.taxableValue)),
    newRowTaxable: money(D(row.taxableValue).minus(sumOldTaxable).plus(sumNewTaxable)),
    oldCgst: money(oldCgst),
    newCgst: money(newCgst),
    oldSgst: money(oldSgst),
    newSgst: money(newSgst),
    oldIgst: money(oldIgst),
    newIgst: money(newIgst),
    oldTotalTax: money(oldCgst.plus(oldSgst).plus(oldIgst)),
    newTotalTax: money(newTotalTax),
    taxWords,
    lines,
  };
}

// Numeric replacement pairs the PDF editor will apply. Old values that are
// unchanged (or ambiguous) drop out here.
export function repriceReplacements(
  r: ShippingReprice
): Array<{ old: number; new: number }> {
  const pairs: Array<{ old: number; new: number }> = [
    { old: r.oldServiceTaxable, new: r.newServiceTaxable },
    { old: r.oldServiceHead, new: r.newServiceHead },
    { old: r.oldRowTaxable, new: r.newRowTaxable },
    { old: r.oldCgst, new: r.newCgst },
    { old: r.oldSgst, new: r.newSgst },
    { old: r.oldIgst, new: r.newIgst },
    { old: r.oldTotalTax, new: r.newTotalTax },
  ];
  const out: Array<{ old: number; new: number }> = [];
  for (const p of pairs) {
    if (Math.abs(p.old - p.new) < 0.005) continue; // nothing to change
    const clash = out.find((o) => Math.abs(o.old - p.old) < 0.005);
    if (clash) continue; // same old value already mapped
    out.push(p);
  }
  return out;
}
