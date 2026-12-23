import { NextRequest, NextResponse } from "next/server";
import { data } from "@/lib/data";
import { getOrderLineItems } from "@/lib/shopify";
import {
  applyStockUpdates,
  buildStockPreview,
  hintsFromLineItems,
  ledgerFromEntries,
  type StockUpdate,
} from "@/lib/stock";

// Preview for the stock popup: current ready-stock metafields per product
// handle, plus (for orders) the size hints from the order's line items and the
// booking-time ledger used to prefill the RTO restore.
export async function GET(request: NextRequest) {
  try {
    const params = request.nextUrl.searchParams;
    const handlesParam = params.get("handles") || "";
    const orderId = params.get("orderId");

    let handles = handlesParam
      ? handlesParam.split(",").map((h) => h.trim()).filter(Boolean)
      : [];

    let hints: ReturnType<typeof hintsFromLineItems> = [];
    let ledger = null;

    if (orderId) {
      const order = await data.getOrderById(orderId);
      if (order) {
        ledger = order.stockConsumed ?? null;
        const lineItems = await getOrderLineItems(order.shopifyOrderId);
        hints = hintsFromLineItems(lineItems);
        handles = [
          ...new Set([...handles, ...lineItems.map((li) => li.productHandle)]),
        ].filter(Boolean);
      }
    }

    const preview = handles.length
      ? await buildStockPreview(handles)
      : { items: [], warnings: [] };

    return NextResponse.json({
      success: true,
      items: preview.items,
      hints,
      ledger,
      warnings: preview.warnings,
    });
  } catch (error) {
    console.error("Stock preview error:", error);
    return NextResponse.json(
      {
        success: false,
        error: error instanceof Error ? error.message : "Unknown error",
      },
      { status: 500 }
    );
  }
}

// Apply the counts the user set in the popup. Absolute values only — sizes not
// included (or unchanged) stay untouched. With orderId + mode=book the diff is
// saved as the order's ledger; with mode=restore the existing ledger is marked
// restored.
export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const updates: StockUpdate[] = Array.isArray(body.updates) ? body.updates : [];
    const orderId: string | undefined = body.orderId;
    const mode: "book" | "restore" = body.mode === "restore" ? "restore" : "book";

    if (!updates.length) {
      return NextResponse.json(
        { success: false, error: "No stock updates provided" },
        { status: 400 }
      );
    }

    const result = await applyStockUpdates(updates);

    if (orderId) {
      if (mode === "book") {
        const ledger = ledgerFromEntries(result.entries);
        if (ledger) {
          await data.updateStockLedger(orderId, ledger);
        } else {
          // Nothing changed this booking — clear any stale ledger.
          await data.updateStockLedger(orderId, null);
        }
      } else {
        const order = await data.getOrderById(orderId);
        if (order?.stockConsumed && !order.stockConsumed.restoredAt) {
          await data.updateStockLedger(orderId, {
            ...order.stockConsumed,
            restoredAt: new Date().toISOString().split("T")[0],
          });
        }
      }
    }

    return NextResponse.json({
      success: true,
      entries: result.entries,
      warnings: result.warnings,
    });
  } catch (error) {
    console.error("Stock apply error:", error);
    return NextResponse.json(
      {
        success: false,
        error: error instanceof Error ? error.message : "Unknown error",
      },
      { status: 500 }
    );
  }
}
