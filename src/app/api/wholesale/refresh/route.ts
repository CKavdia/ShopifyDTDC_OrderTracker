import { NextResponse } from "next/server";
import { data } from "@/lib/data";
import { trackShipment } from "@/lib/dtdc";
import { isApiTrackedCourier } from "@/lib/couriers";
import { resolveStatus } from "@/lib/status-machine";

const TERMINAL_STATUSES = new Set(["Delivered", "RTO Received", "Cancelled", "Completed"]);

export async function POST() {
  try {
    const shipments = await data.getWholesaleShipments();

    const active = shipments.filter(
      (s) =>
        s.trackingNumber &&
        isApiTrackedCourier(s.courierPartner) &&
        !TERMINAL_STATUSES.has(s.deliveryStatus)
    );

    if (active.length === 0) {
      return NextResponse.json({
        success: true,
        refreshed: 0,
        message: "No active wholesale shipments to refresh",
      });
    }

    let refreshed = 0;
    let errors = 0;
    const results: Array<{ trackingNumber: string; status: string; error?: string }> = [];

    for (const shipment of active) {
      const result = await trackShipment(shipment.trackingNumber);

      if (result.success) {
        const resolvedStatus = resolveStatus(result.deliveryStatus, shipment.deliveryStatus);
        try {
          await data.updateWholesaleTracking(shipment.id, {
            deliveryStatus: resolvedStatus,
            originCity: result.originCity,
            expectedDeliveryDate: result.expectedDeliveryDate,
            deliveredDate: result.deliveredDate,
            receiverName: result.receiverName,
            reasonCode: result.reasonCode,
            reasonDesc: result.reasonDesc,
            attemptCount: result.attemptCount,
            workerMobile: result.workerMobile,
            lastUpdated: new Date().toISOString().split("T")[0],
            trackingTimeline: result.timeline,
          });
          refreshed++;
          results.push({
            trackingNumber: shipment.trackingNumber,
            status: resolvedStatus,
          });
        } catch (updateError) {
          errors++;
          results.push({
            trackingNumber: shipment.trackingNumber,
            status: "Error",
            error: updateError instanceof Error ? updateError.message : "Notion update failed",
          });
        }
      } else {
        errors++;
        results.push({
          trackingNumber: shipment.trackingNumber,
          status: "Error",
          error: result.error,
        });
      }

      await new Promise((resolve) => setTimeout(resolve, 500));
    }

    return NextResponse.json({
      success: true,
      refreshed,
      errors,
      total: active.length,
      results,
    });
  } catch (error) {
    console.error("Wholesale tracking refresh error:", error);
    return NextResponse.json(
      {
        success: false,
        error: error instanceof Error ? error.message : "Unknown error",
      },
      { status: 500 }
    );
  }
}
