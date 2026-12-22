// Server-only: mint ledger rows (invoice numbers) for every eligible Shopify
// order that doesn't have one yet, so the invoice ledger stays complete
// without manual downloads. Eligibility mirrors the range export plus the
// delivered-COD rule: paid on Shopify (any fulfillment state), or Delivered
// per Notion. Bounded to the current financial year (Apr 1 IST) — invoice
// numbering and GSTR-1 are per-FY.
import { data } from "../data";
import { getPaidOrdersSince } from "../shopify";
import { prepareInvoiceItem } from "./generate.server";
import { financialYear } from "./numbering";

const TZ_OFFSET = "+05:30";
// Test orders below this number never enter the books (same guard getOrders
// applies to Notion rows).
const TEST_ORDER_FLOOR = 1025;

export interface IssuePendingResult {
  // Eligible orders that had no invoice and were minted now.
  issued: number;
  // Eligible orders that already had an invoice.
  alreadyIssued: number;
  // Failures, one line each — the run continues past per-order errors.
  failed: string[];
}

export async function issuePendingInvoices(): Promise<IssuePendingResult> {
  const now = new Date();
  // Apr = month index 3; the fiscal year starts April 1.
  const fyStartYear =
    now.getMonth() >= 3 ? now.getFullYear() : now.getFullYear() - 1;
  const minISO = `${fyStartYear}-04-01T00:00:00${TZ_OFFSET}`;
  const fyStartDate = `${fyStartYear}-04-01`;

  const [delivered, paidOrders, issued] = await Promise.all([
    data.getOrders({ status: "Delivered" }),
    getPaidOrdersSince(minISO),
    data.listInvoices(),
  ]);

  const invoicedIds = new Set(
    issued.filter((inv) => inv.shopifyOrderId).map((inv) => inv.shopifyOrderId)
  );

  // shopifyOrderId -> { date, orderNumber, customerName }. Paid (Shopify) wins
  // over Delivered (Notion) for shared ids — richer data, and the date is the
  // same order date either way.
  const pending = new Map<
    string,
    { date: Date; orderNumber: string; customerName: string }
  >();

  for (const o of paidOrders) {
    if (o.cancelled_at) continue; // paid-then-cancelled; refunded drop out via financial_status
    const id = String(o.id);
    if (invoicedIds.has(id)) continue;
    const seq = parseInt(o.name.replace(/\D/g, ""), 10);
    if (Number.isFinite(seq) && seq <= TEST_ORDER_FLOOR) continue;
    const c = o.customer;
    pending.set(id, {
      date: new Date(o.created_at),
      orderNumber: o.name,
      customerName:
        c ? `${c.first_name || ""} ${c.last_name || ""}`.trim() : "",
    });
  }

  for (const n of delivered) {
    if (!n.shopifyOrderId || invoicedIds.has(n.shopifyOrderId)) continue;
    if (pending.has(n.shopifyOrderId)) continue; // already queued as Paid
    // Keep both halves in the same FY window (Notion delivered rows reach
    // back past April).
    if (n.orderDate && n.orderDate.slice(0, 10) < fyStartDate) continue;
    const seq = parseInt(n.orderNumber.replace(/\D/g, ""), 10);
    if (Number.isFinite(seq) && seq <= TEST_ORDER_FLOOR) continue;
    pending.set(n.shopifyOrderId, {
      // Notion stores a plain date; midday IST is safe against TZ shifts.
      date: new Date(`${n.orderDate}T12:00:00${TZ_OFFSET}`),
      orderNumber: n.orderNumber,
      customerName: n.customerName,
    });
  }

  const result: IssuePendingResult = {
    issued: 0,
    alreadyIssued: 0,
    failed: [],
  };

  // Count eligible orders that already have an invoice (they stay untouched).
  for (const o of paidOrders) {
    if (!o.cancelled_at && invoicedIds.has(String(o.id))) result.alreadyIssued++;
  }
  for (const n of delivered) {
    if (
      n.shopifyOrderId &&
      !pending.has(n.shopifyOrderId) &&
      invoicedIds.has(n.shopifyOrderId) &&
      (!n.orderDate || n.orderDate.slice(0, 10) >= fyStartDate)
    )
      result.alreadyIssued++;
  }
  if (pending.size === 0) return result;

  // Newest last: minting in date order keeps the minted sequence aligned with
  // date order, so the per-mint renumber walk stays a no-op once the series
  // is clean. The walk fixes any residual disorder regardless.
  const ordered = [...pending.entries()].sort(
    (a, b) => a[1].date.getTime() - b[1].date.getTime()
  );

  for (const [id, p] of ordered) {
    try {
      await prepareInvoiceItem(id, {
        invoiceDate: p.date,
        orderNumber: p.orderNumber,
        customerName: p.customerName,
      });
      result.issued++;
    } catch (e) {
      result.failed.push(
        `${p.orderNumber}: ${e instanceof Error ? e.message : String(e)}`
      );
    }
  }
  return result;
}

// Current FY label ("2026-27") — handy for callers logging the run.
export function currentFinancialYear(): string {
  return financialYear(new Date());
}
