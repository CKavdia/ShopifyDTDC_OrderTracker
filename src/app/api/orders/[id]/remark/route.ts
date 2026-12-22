import { NextRequest, NextResponse } from "next/server";
import { data } from "@/lib/data";

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const body = await request.json();
    const remark = typeof body?.remark === "string" ? body.remark.trim() : "";

    if (!remark) {
      return NextResponse.json(
        { success: false, error: "remark must be a non-empty string" },
        { status: 400 }
      );
    }

    await data.addOrderRemark(id, remark);
    return NextResponse.json({ success: true, remark });
  } catch (error) {
    console.error("Add remark error:", error);
    return NextResponse.json(
      {
        success: false,
        error: error instanceof Error ? error.message : "Unknown error",
      },
      { status: 500 }
    );
  }
}
