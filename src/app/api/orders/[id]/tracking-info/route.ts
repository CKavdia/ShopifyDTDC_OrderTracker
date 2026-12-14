import { NextRequest, NextResponse } from "next/server";
import { data } from "@/lib/data";
import { findCourier } from "@/lib/couriers";
import { pushTrackingCorrection } from "@/lib/shopify";

interface ExtraTrackingInput {
  number?: unknown;
  courier?: unknown;
}

/**
 * Manual corrections from the "Manage tracking" (3-dots) dialog:
 * - fix a wrongly typed primary tracking number / courier
 * - add or remove extra AWBs on the same order (split shipments)
 * Only fields present in the body are written.
 */
export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const body = await request.json();
    const { trackingNumber, courierPartner, extraTracking, notifyCustomer } = body as {
      trackingNumber?: string;
      courierPartner?: string;
      extraTracking?: ExtraTrackingInput[];
      notifyCustomer?: boolean;
    };

    if (
      trackingNumber === undefined &&
      courierPartner === undefined &&
      extraTracking === undefined
    ) {
      return NextResponse.json(
        { success: false, error: "Nothing to update" },
        { status: 400 }
      );
    }

    const order = await data.getOrderById(id);
    if (!order) {
      return NextResponse.json(
        { success: false, error: "Order not found" },
        { status: 404 }
      );
    }

    const info: {
      trackingNumber?: string;
      courierPartner?: string;
      extraTracking?: { number: string; courier: string }[];
    } = {};

    if (trackingNumber !== undefined) {
      const trimmed = String(trackingNumber).trim();
      if (!trimmed) {
        return NextResponse.json(
          { success: false, error: "Tracking number cannot be blank" },
          { status: 400 }
        );
      }
      info.trackingNumber = trimmed;
    }

    if (courierPartner !== undefined) {
      const name = String(courierPartner).trim();
      if (!name) {
        return NextResponse.json(
          { success: false, error: "Courier cannot be blank" },
          { status: 400 }
        );
      }
      // Guard against typos: only registry couriers (or "Hand Delivery") pass.
      if (name !== "Hand Delivery" && !findCourier(name)) {
        return NextResponse.json(
          { success: false, error: `Unknown courier: ${name}` },
          { status: 400 }
        );
      }
      info.courierPartner = name;
    }

    if (extraTracking !== undefined) {
      if (!Array.isArray(extraTracking)) {
        return NextResponse.json(
          { success: false, error: "extraTracking must be a list" },
          { status: 400 }
        );
      }
      const entries: { number: string; courier: string }[] = [];
      for (const entry of extraTracking) {
        const number = String(entry?.number ?? "").trim();
        if (!number) continue;
        const courier = String(entry?.courier ?? "DTDC").trim() || "DTDC";
        if (courier !== "Hand Delivery" && !findCourier(courier)) {
          return NextResponse.json(
            { success: false, error: `Unknown courier: ${courier}` },
            { status: 400 }
          );
        }
        // Skip any entry that duplicates the primary number
        if (number === order.trackingNumber) continue;
        if (entries.some((e) => e.number === number)) continue;
        entries.push({ number, courier });
      }
      info.extraTracking = entries;
    }

    await data.updateOrderTrackingInfo(id, info);

    // Always mirror the correction to the existing Shopify fulfillment so the
    // order-status page shows the right AWB. notifyCustomer only decides
    // whether Shopify also re-sends its shipping-confirmation email.
    // Best-effort: the Notion write above already succeeded, so a Shopify
    // failure is reported as a warning, not an error.
    let shopifyPushed = false;
    let shopifyError: string | undefined;
    const primaryTouched =
      info.trackingNumber !== undefined || info.courierPartner !== undefined;
    if (primaryTouched && order.trackingNumber) {
      try {
        await pushTrackingCorrection(
          order.shopifyOrderId,
          info.trackingNumber ?? order.trackingNumber,
          (info.courierPartner ?? order.courierPartner) || "DTDC",
          notifyCustomer === true
        );
        shopifyPushed = true;
      } catch (err) {
        shopifyError =
          err instanceof Error ? err.message : "Shopify tracking update failed";
        console.error(
          `Shopify tracking correction failed for ${order.orderNumber}:`,
          shopifyError
        );
      }
    }

    return NextResponse.json({ success: true, shopifyPushed, shopifyError });
  } catch (error) {
    console.error("Update tracking info error:", error);
    return NextResponse.json(
      {
        success: false,
        error: error instanceof Error ? error.message : "Unknown error",
      },
      { status: 500 }
    );
  }
}
