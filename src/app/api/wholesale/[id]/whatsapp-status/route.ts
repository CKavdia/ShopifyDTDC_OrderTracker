import { NextRequest, NextResponse } from "next/server";
import { data } from "@/lib/data";

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const { action } = await request.json();

    if (action === "markSent") {
      await data.markWholesaleWhatsAppSent(id);
      return NextResponse.json({ success: true });
    }
    if (action === "followUp") {
      await data.recordWholesaleWhatsAppFollowUp(id);
      return NextResponse.json({ success: true });
    }
    return NextResponse.json(
      { success: false, error: "Unknown action" },
      { status: 400 }
    );
  } catch (error) {
    console.error("Wholesale WhatsApp status error:", error);
    return NextResponse.json(
      {
        success: false,
        error: error instanceof Error ? error.message : "Unknown error",
      },
      { status: 500 }
    );
  }
}
