import { NextResponse } from "next/server";
import { issuePendingInvoices } from "@/lib/invoice/issue";

export const runtime = "nodejs";

// Manual "Issue all pending": mint ledger rows for every eligible order that
// has no invoice yet (paid on Shopify, or Delivered per Notion, this FY).
// Returns per-order failure messages so the UI can show what didn't issue.
export async function POST() {
  try {
    const result = await issuePendingInvoices();
    return NextResponse.json(result);
  } catch (err) {
    console.error("Issue all pending failed:", err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Issue failed" },
      { status: 500 }
    );
  }
}
