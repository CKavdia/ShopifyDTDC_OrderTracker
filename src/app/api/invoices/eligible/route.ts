import { NextResponse } from "next/server";
import { getPaidOrdersSince } from "@/lib/shopify";
import { data } from "@/lib/data";
import type { EligibleInvoiceRow } from "@/lib/data/types";

export const runtime = "nodejs";

const TZ_OFFSET = "+05:30";

// Test orders at or below this number never enter the books (same guard the
// auto-issue applies) — without it they would sit here as "not issued" forever.
const TEST_ORDER_FLOOR = 1025;
const seqOf = (orderNumber: string) =>
  parseInt(orderNumber.replace(/\D/g, ""), 10);

// Shopify orders eligible for invoicing: paid (any fulfillment state), or
// delivered per Notion (covers COD delivered). Bounded to the current financial
// year (Apr 1 IST). Returns rows newest-first with issued-invoice state joined.
export async function GET() {
  try {
    const now = new Date();
    // Apr = month index 3; the fiscal year starts April 1.
    const fyStartYear = now.getMonth() >= 3 ? now.getFullYear() : now.getFullYear() - 1;
    const minISO = `${fyStartYear}-04-01T00:00:00${TZ_OFFSET}`;
    const fyStartDate = `${fyStartYear}-04-01`;

    const [delivered, paidOrders, issued] = await Promise.all([
      data.getOrders({ status: "Delivered" }),
      getPaidOrdersSince(minISO),
      data.listInvoices(),
    ]);

    // shopifyOrderId -> issued retail invoice (wholesale rows have no order id;
    // first match wins — one retail invoice per order).
    const invoiceByOrderId = new Map(
      issued
        .filter((inv) => inv.shopifyOrderId)
        .map((inv) => [inv.shopifyOrderId, inv])
    );
    const issuedOf = (id: string) => {
      const inv = invoiceByOrderId.get(id);
      return inv
        ? { invoiceNo: inv.invoiceNo, invoiceDate: inv.invoiceDate }
        : { invoiceNo: "", invoiceDate: "" };
    };

    const rows: EligibleInvoiceRow[] = [];
    const paidIds = new Set<string>();
    let skippedNoShopify = 0;

    for (const o of paidOrders) {
      if (o.cancelled_at) continue; // paid-then-cancelled; refunded ones drop out via financial_status
      const seq = seqOf(o.name);
      if (Number.isFinite(seq) && seq <= TEST_ORDER_FLOOR) continue;
      const id = String(o.id);
      paidIds.add(id);
      const c = o.customer;
      rows.push({
        shopifyOrderId: id,
        orderNumber: o.name,
        customerName:
          c
            ? `${c.first_name || ""} ${c.last_name || ""}`.trim()
            : "",
        orderDate: o.created_at,
        total: parseFloat(o.current_total_price || o.total_price || "0"),
        basis: "Paid",
        paymentMethod: (o.payment_gateway_names || []).some((g) => {
          const gl = g.toLowerCase();
          return (
            gl.includes("cash on delivery") ||
            gl.includes("cod") ||
            gl.includes("payment pending")
          );
        })
          ? "COD"
          : "Prepaid",
        ...issuedOf(id),
      });
    }

    for (const n of delivered) {
      if (!n.shopifyOrderId) {
        skippedNoShopify++;
        continue;
      }
      // Keep both halves of the merge in the same FY window.
      if (n.orderDate && n.orderDate.slice(0, 10) < fyStartDate) continue;
      const seq = seqOf(n.orderNumber);
      if (Number.isFinite(seq) && seq <= TEST_ORDER_FLOOR) continue;
      if (paidIds.has(n.shopifyOrderId)) continue; // already listed as Paid
      rows.push({
        shopifyOrderId: n.shopifyOrderId,
        orderNumber: n.orderNumber,
        customerName: n.customerName,
        orderDate: n.orderDate,
        total: n.orderTotal,
        basis: "Delivered",
        paymentMethod: n.paymentMethod,
        ...issuedOf(n.shopifyOrderId),
      });
    }

    rows.sort(
      (a, b) => new Date(b.orderDate).getTime() - new Date(a.orderDate).getTime()
    );

    return NextResponse.json({
      rows,
      fyStart: fyStartDate,
      notIssued: rows.filter((r) => !r.invoiceNo).length,
      skippedNoShopify,
    });
  } catch (err) {
    console.error("Failed to list eligible orders:", err);
    return NextResponse.json(
      {
        error:
          err instanceof Error
            ? err.message
            : "Failed to list eligible orders",
      },
      { status: 500 }
    );
  }
}
