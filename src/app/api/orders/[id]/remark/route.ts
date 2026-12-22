import { NextRequest, NextResponse } from "next/server";
import { data } from "@/lib/data";

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const body = await request.json();
    const remark = typeof body?.remark === "string" ? body.remark.trim() : null;

    if (remark === null) {
      return NextResponse.json(
        { success: false, error: "remark must be a string" },
        { status: 400 }
      );
    }

    await data.updateOrderRemark(id, remark);
    return NextResponse.json({ success: true, remark });
  } catch (error) {
    console.error("Update remark error:", error);
    return NextResponse.json(
      {
        success: false,
        error: error instanceof Error ? error.message : "Unknown error",
      },
      { status: 500 }
    );
  }
}
