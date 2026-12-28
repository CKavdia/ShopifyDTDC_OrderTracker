import { NextRequest, NextResponse } from "next/server";
import { data } from "@/lib/data";

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const { mode } = await request.json();

    if (mode !== "Air" && mode !== "Road") {
      return NextResponse.json(
        { success: false, error: "Mode must be Air or Road" },
        { status: 400 }
      );
    }

    await data.updateWholesaleShippingMode(id, mode);
    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("Update wholesale shipping mode error:", error);
    return NextResponse.json(
      {
        success: false,
        error: error instanceof Error ? error.message : "Unknown error",
      },
      { status: 500 }
    );
  }
}
