import { NextRequest, NextResponse } from "next/server";
import { data } from "@/lib/data";

export async function GET() {
  try {
    const shipments = await data.getWholesaleShipments();
    return NextResponse.json({ success: true, shipments });
  } catch (error) {
    console.error("Wholesale shipments fetch error:", error);
    return NextResponse.json(
      {
        success: false,
        error: error instanceof Error ? error.message : "Unknown error",
      },
      { status: 500 }
    );
  }
}

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const {
      customerName,
      customerPhone,
      shippingAddress,
      destinationCity,
      destinationPincode,
      trackingNumber,
      courierPartner,
      weightKg,
    } = body;

    if (!customerName || typeof customerName !== "string") {
      return NextResponse.json(
        { success: false, error: "Customer name is required" },
        { status: 400 }
      );
    }
    // Weight arrives as kg from the UI; store grams.
    const weightKgNum = parseFloat(weightKg);
    if (isNaN(weightKgNum) || weightKgNum < 0) {
      return NextResponse.json(
        { success: false, error: "Weight (kg) must be a non-negative number" },
        { status: 400 }
      );
    }

    const shipment = await data.createWholesaleShipment({
      customerName,
      customerPhone: customerPhone || "",
      shippingAddress: shippingAddress || "",
      destinationCity: destinationCity || "",
      destinationPincode: destinationPincode || "",
      trackingNumber: trackingNumber || "",
      courierPartner: courierPartner || "DTDC",
      weightGrams: Math.round(weightKgNum * 1000),
    });

    return NextResponse.json({ success: true, shipment });
  } catch (error) {
    console.error("Wholesale shipment create error:", error);
    return NextResponse.json(
      {
        success: false,
        error: error instanceof Error ? error.message : "Unknown error",
      },
      { status: 500 }
    );
  }
}
