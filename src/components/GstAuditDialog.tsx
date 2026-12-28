"use client";

import { Button } from "@/components/ui/button";
import { Loader2 } from "lucide-react";
import type { InvoiceRecord } from "@/lib/data/types";
import type { AuditIssue } from "@/lib/invoice/audit";

// Lists the GST anomalies found on one invoice and offers the two actions:
// re-render a wholesale PDF with the fee re-rated, or mark the row reviewed.
export function GstAuditDialog({
  inv,
  issues,
  onClose,
  onMarkReviewed,
  onRerender,
  rerendering,
}: {
  inv: InvoiceRecord | null;
  issues: AuditIssue[];
  onClose: () => void;
  onMarkReviewed: () => void;
  onRerender: () => void;
  rerendering: boolean;
}) {
  if (!inv) return null;
  const fixable = issues.some((i) => i.fixable);
  const canRerender =
    inv.type === "wholesale" &&
    fixable &&
    (inv.lineItems?.length ?? 0) > 0 &&
    !inv.filed;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
      <div className="w-full max-w-lg rounded-lg border border-zinc-700 bg-zinc-900 p-5 shadow-xl">
        <h3 className="text-base font-semibold text-zinc-100">
          GST review — {inv.invoiceNo}
        </h3>
        <p className="mt-1 text-xs text-zinc-400">
          {inv.type === "wholesale" ? "Wholesale" : "Retail"} invoice ·{" "}
          {inv.customerName || "no customer"}
        </p>

        <ul className="mt-4 space-y-2 max-h-72 overflow-y-auto">
          {issues.map((issue, i) => (
            <li
              key={i}
              className={
                issue.severity === "error"
                  ? "rounded border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-200"
                  : "rounded border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-200"
              }
            >
              {issue.message}
              {issue.fixable && (
                <span className="mt-1 block text-[10px] text-zinc-400">
                  Fixable: re-rendering re-bills the shipping fee at{" "}
                  {issue.suggestedRate}% — its total and the invoice total stay
                  identical.
                </span>
              )}
            </li>
          ))}
        </ul>

        {inv.type === "retail" && fixable && (
          <p className="mt-3 text-[11px] text-zinc-400">
            Retail invoice: downloading it again regenerates the PDF under the
            slab rule; the Update Invoice button fixes forced pricing.
          </p>
        )}

        <div className="mt-5 flex justify-end gap-2">
          <Button
            size="sm"
            variant="outline"
            className="border-zinc-600/40 text-zinc-300 hover:bg-zinc-500/10 bg-transparent"
            onClick={onClose}
          >
            Close
          </Button>
          <Button
            size="sm"
            variant="outline"
            className="border-zinc-600/40 text-zinc-300 hover:bg-zinc-500/10 bg-transparent"
            onClick={onMarkReviewed}
            title="Hide this badge — the issues stay recorded in the dialog"
          >
            Mark reviewed
          </Button>
          {canRerender && (
            <Button
              size="sm"
              className="bg-amber-500 text-black hover:bg-amber-400"
              disabled={rerendering}
              onClick={onRerender}
            >
              {rerendering ? (
                <Loader2 className="h-4 w-4 mr-1.5 animate-spin" />
              ) : null}
              Re-render PDF with corrected GST
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}
