import { NextRequest, NextResponse } from "next/server";
import { notionProvider as data } from "@/lib/data/notion";

export const runtime = "nodejs";

// Re-issue a wholesale ledger row's PDF from its own frozen snapshot with the
// shipping/COD fee re-rated under the slab rule. The fee's tax-inclusive
// total and the invoice's grand total stay identical; the row's Taxable
// Value / CGST / SGST / IGST and line snapshot update to match the PDF.
export async function POST(request: NextRequest) {
  try {
    const body = (await request.json().catch(() => ({}))) as { pageId?: string };
    if (!body.pageId) {
      return NextResponse.json({ error: "pageId is required." }, { status: 400 });
    }
    const result = await data.rerenderWholesaleInvoice(body.pageId);
    return NextResponse.json({ ok: true, ...result });
  } catch (err) {
    console.error("Wholesale PDF re-render failed:", err);
    return NextResponse.json(
      {
        error:
          err instanceof Error ? err.message : "Re-rendering the PDF failed",
      },
      { status: 500 }
    );
  }
}
