import { NextResponse } from "next/server";
import { data } from "@/lib/data";

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const body = await request.json();
    const { collabCharge } = body;

    if (collabCharge !== null && typeof collabCharge !== "number") {
      return NextResponse.json(
        { success: false, error: "collabCharge must be a number or null" },
        { status: 400 }
      );
    }

    await data.updateInfluencerCollabCharge(id, collabCharge || 0);
    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("Update influencer collab-charge error:", error);
    return NextResponse.json(
      {
        success: false,
        error: error instanceof Error ? error.message : "Unknown error",
      },
      { status: 500 }
    );
  }
}
