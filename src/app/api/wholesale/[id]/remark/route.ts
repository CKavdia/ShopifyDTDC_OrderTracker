import { NextRequest, NextResponse } from "next/server";
import { data } from "@/lib/data";

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const { remark } = await request.json();

    if (!remark || typeof remark !== "string") {
      return NextResponse.json(
        { success: false, error: "Remark is required" },
        { status: 400 }
      );
    }

    await data.addWholesaleRemark(id, remark.trim());
    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("Add wholesale remark error:", error);
    return NextResponse.json(
      {
        success: false,
        error: error instanceof Error ? error.message : "Unknown error",
      },
      { status: 500 }
    );
  }
}
