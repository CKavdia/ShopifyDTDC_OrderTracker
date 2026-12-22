import { NextRequest, NextResponse } from "next/server";
import { data } from "@/lib/data";

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const { weightKg } = await request.json();

    const weightKgNum = parseFloat(weightKg);
    if (isNaN(weightKgNum) || weightKgNum < 0) {
      return NextResponse.json(
        { success: false, error: "Weight (kg) must be a non-negative number" },
        { status: 400 }
      );
    }

    await data.updateWholesaleWeight(id, Math.round(weightKgNum * 1000));
    return NextResponse.json({ success: true, weightGrams: Math.round(weightKgNum * 1000) });
  } catch (error) {
    console.error("Update wholesale weight error:", error);
    return NextResponse.json(
      {
        success: false,
        error: error instanceof Error ? error.message : "Unknown error",
      },
      { status: 500 }
    );
  }
}
