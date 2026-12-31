import { NextRequest, NextResponse } from "next/server";
import { data } from "@/lib/data";
import {
  addShopifyOrderTags,
  cancelShopifyOrder,
  pushShopifyShipmentStatus,
} from "@/lib/shopify";

const NOTION_ID_REGEX = /^[0-9a-f]{8}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{12}$/i;

export async function POST(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    if (!NOTION_ID_REGEX.test(id)) {
      return NextResponse.json(
        { success: false, error: "Invalid order ID" },
        { status: 400 }
      );
    }

    await data.markRtoWhatsAppSent(id);
    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("Mark RTO WhatsApp sent error:", error);
    return NextResponse.json(
      {
        success: false,
        error: error instanceof Error ? error.message : "Unknown error",
      },
      { status: 500 }
    );
  }
}

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    if (!NOTION_ID_REGEX.test(id)) {
      return NextResponse.json(
        { success: false, error: "Invalid order ID" },
        { status: 400 }
      );
    }
    const body = await request.json();
    const { status } = body;

    if (status !== "Reachable" && status !== "Cancel" && status !== "No Reply") {
      return NextResponse.json(
        { success: false, error: "Invalid RTO confirmation status" },
        { status: 400 }
      );
    }

    await data.updateRtoConfirmation(id, status);

    // "Cancel" confirmation means the customer declined the delivery — cancel
    // the order on Shopify too, then record the cancellation in Notion so the
    // Delivery Status leaves "RTO" (the Shopify sync only reconciles Unfulfilled
    // orders, so RTO orders must be updated here directly).
    const warnings: string[] = [];
    const order = await data.getOrderById(id);
    const shopifyOrderId = order?.shopifyOrderId;
    if (shopifyOrderId) {
      // Tag the order on Shopify so anyone there can see it reached RTO,
      // whatever the confirmation turned out to be.
      try {
        await addShopifyOrderTags(shopifyOrderId, ["RTO"]);
      } catch (tagError) {
        console.error("Shopify tagging failed during RTO confirm:", tagError);
        warnings.push("RTO confirmation saved, but adding the RTO tag on Shopify failed.");
      }
      // Every confirmation flavour (Reachable / Cancel / No Reply) means the
      // delivery was attempted and did not complete — reflect that on the
      // Shopify delivery status so a stale "Out for delivery" badge doesn't
      // keep implying the parcel is still moving toward the customer.
      try {
        await pushShopifyShipmentStatus(shopifyOrderId, "ATTEMPTED_DELIVERY");
      } catch (statusError) {
        console.error("Shipment status push failed during RTO confirm:", statusError);
        warnings.push("RTO confirmation saved, but updating the delivery status on Shopify failed.");
      }
      if (status === "Cancel") {
        try {
          await cancelShopifyOrder(shopifyOrderId, "RTO confirmation: customer requested cancel", { email: false });
        } catch (shopifyError) {
          const msg =
            shopifyError instanceof Error ? shopifyError.message : "Unknown error";
          // 404 = order already cancelled or doesn't exist on Shopify — nothing to do
          if (!msg.includes("(404)")) {
            console.error("Shopify cancellation failed during RTO confirm:", shopifyError);
            return NextResponse.json(
              {
                success: false,
                error: `RTO confirmation saved, but Shopify cancellation failed: ${msg}`,
              },
              { status: 502 }
            );
          }
        }
        try {
          await data.cancelOrder(id, "Cancelled via RTO confirmation");
        } catch (notionErr) {
          console.error("Shopify cancelled but Notion cancellation update failed:", notionErr);
          warnings.push("Cancelled on Shopify but Notion status update failed. Trigger a sync to reconcile.");
        }
      }
    } else if (status === "Cancel") {
      warnings.push("Order has no Shopify Order ID — cancelled in Notion only.");
    }

    return NextResponse.json({ success: true, ...(warnings.length ? { warning: warnings.join(" ") } : {}) });
  } catch (error) {
    console.error("Update RTO confirmation error:", error);
    return NextResponse.json(
      {
        success: false,
        error: error instanceof Error ? error.message : "Unknown error",
      },
      { status: 500 }
    );
  }
}

export async function PUT(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    if (!NOTION_ID_REGEX.test(id)) {
      return NextResponse.json(
        { success: false, error: "Invalid order ID" },
        { status: 400 }
      );
    }
    await data.recordRtoFollowUp(id);
    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("Record RTO follow-up error:", error);
    return NextResponse.json(
      {
        success: false,
        error: error instanceof Error ? error.message : "Unknown error",
      },
      { status: 500 }
    );
  }
}
