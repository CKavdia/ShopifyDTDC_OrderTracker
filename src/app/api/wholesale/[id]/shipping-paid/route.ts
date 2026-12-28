import { NextRequest, NextResponse } from "next/server";
import { data } from "@/lib/data";

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const { paid } = await request.json();

    if (typeof paid !== "boolean") {
      return NextResponse.json(
        { success: false, error: "Paid must be a boolean" },
        { status: 400 }
      );
    }

    await data.updateWholesaleShippingChargePaid(id, paid);
    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("Update wholesale shipping paid error:", error);
    return NextResponse.json(
      {
        success: false,
        error: error instanceof Error ? error.message : "Unknown error",
      },
      { status: 500 }
    );
  }
}
