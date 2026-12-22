import { NextRequest, NextResponse } from "next/server";
import { data } from "@/lib/data";
import { trackShipment } from "@/lib/dtdc";
import { isApiTrackedCourier } from "@/lib/couriers";
import { resolveStatus } from "@/lib/status-machine";

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;

    const shipments = await data.getWholesaleShipments();
    const shipment = shipments.find((s) => s.id === id);

    if (!shipment) {
      return NextResponse.json(
        { success: false, error: "Wholesale shipment not found" },
        { status: 404 }
      );
    }

    if (!shipment.trackingNumber) {
      return NextResponse.json(
        { success: false, error: "No tracking number assigned yet" },
        { status: 400 }
      );
    }

    if (!isApiTrackedCourier(shipment.courierPartner)) {
      return NextResponse.json(
        {
          success: false,
          error: `Courier "${shipment.courierPartner}" cannot be polled via the tracking API`,
        },
        { status: 400 }
      );
    }

    const result = await trackShipment(shipment.trackingNumber);
    if (!result.success) {
      return NextResponse.json(
        { success: false, error: result.error },
        { status: 502 }
      );
    }

    const resolvedStatus = resolveStatus(result.deliveryStatus, shipment.deliveryStatus);
    await data.updateWholesaleTracking(id, {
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

    return NextResponse.json({ success: true, status: resolvedStatus });
  } catch (error) {
    console.error("Wholesale refresh error:", error);
    return NextResponse.json(
      {
        success: false,
        error: error instanceof Error ? error.message : "Unknown error",
      },
      { status: 500 }
    );
  }
}
