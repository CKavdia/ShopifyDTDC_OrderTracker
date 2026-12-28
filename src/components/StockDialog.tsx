"use client";

import { useCallback, useEffect, useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { AlertTriangle, ExternalLink, Loader2 } from "lucide-react";
import type { StockLedger } from "@/lib/data/types";

// Absolute ready-stock counts the user edits by hand. Nothing is auto-deducted:
// the dialog shows what the metafields hold today, the user types the new
// counts, and only changed sizes are written back.
export interface StockUpdatesResult {
  entries: Array<{
    handle: string;
    type: "top" | "bottom";
    size: string;
    from: number;
    to: number;
  }>;
  warnings: string[];
}

interface PreviewItem {
  handle: string;
  productId: number | null;
  stock: { top: Record<string, number>; bottom: Record<string, number> };
  hasReady: boolean;
}

interface Hint {
  handle: string;
  type: "top" | "bottom";
  size: string;
  qty: number;
}

interface StockDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: string;
  // Order context enables line-item hints + ledger restore tracking.
  orderId?: string;
  // Whether the ledger write records the booking, marks a restore, or (for
  // ad-hoc edits) skips the ledger entirely.
  stockMode?: "book" | "restore" | "update";
  // View-only: no save button, no writes — just current counts.
  readOnly?: boolean;
  // Standalone handles (influencer Add Product) when there is no order.
  handles?: string[];
  confirmLabel: string;
  // Runs before the stock write (booking / status change). Return !ok to abort.
  beforeStock?: () => Promise<{ ok: boolean; error?: string }>;
  // Called after the stock write with what changed (or null on abort).
  onDone: (result: StockUpdatesResult | null) => void;
}

const SIZE_ORDER = ["XXS", "XS", "S", "M", "L", "XL", "XXL", "2XL", "3XL", "4XL", "5XL", "6XL", "7XL"];

// Fixed option lists for the added-size dropdowns (taken from the farshi
// salwar set PDP). Sleeve qualifies top-size rows, pattern qualifies
// bottom-size rows; blank qualifier = plain size key ("M" vs "M | Sleeveless").
const SIZE_OPTIONS = ["XXS", "XS", "S", "M", "L", "XL", "2XL", "3XL", "4XL", "5XL", "6XL", "7XL"];
const SLEEVE_OPTIONS = ["As Per Image", "Sleeveless", "3/4th", "Half", "Full", "Bell", "Puff"];
const PATTERN_OPTIONS = ["As Per Image", "Palazzo", "Flare", "Balloon", "Farshi", "Straight"];

function sizeRank(size: string): number {
  const idx = SIZE_ORDER.indexOf(size.toUpperCase());
  return idx === -1 ? SIZE_ORDER.length + 1 : idx;
}

function sortSizes(a: string, b: string): number {
  return sizeRank(a) - sizeRank(b) || a.localeCompare(b);
}

const STOREFRONT_URL = process.env.NEXT_PUBLIC_SHOPIFY_STORE_URL || "";

export function StockDialog({
  open,
  onOpenChange,
  title,
  description,
  orderId,
  stockMode,
  readOnly,
  handles,
  confirmLabel,
  beforeStock,
  onDone,
}: StockDialogProps) {
  const [loading, setLoading] = useState(false);
  const [items, setItems] = useState<PreviewItem[]>([]);
  const [hints, setHints] = useState<Hint[]>([]);
  const [ledger, setLedger] = useState<StockLedger | null>(null);
  const [counts, setCounts] = useState<Record<string, string>>({});
  // Manually added size rows (also how a product with no ready metafields
  // gets its first sizes): key = handle|type|rowId, blank size rows are
  // dropped on save. `qualifier` holds the sleeve (tops) / pattern (bottoms)
  // pick, appended to the map key as "SIZE | qualifier".
  const [addedRows, setAddedRows] = useState<
    Record<string, { size: string; qualifier: string; count: string }>
  >({});
  const [warnings, setWarnings] = useState<string[]>([]);
  const [confirming, setConfirming] = useState(false);

  const loadPreview = useCallback(async () => {
    setLoading(true);
    setWarnings([]);
    try {
      const params = new URLSearchParams();
      if (orderId) params.set("orderId", orderId);
      if (handles?.length) params.set("handles", handles.join(","));
      const res = await fetch(`/api/stock?${params.toString()}`);
      const json = await res.json();
      if (!json.success) {
        setWarnings([json.error || "Failed to load stock"]);
        setItems([]);
        return;
      }
      setItems(json.items || []);
      setHints(json.hints || []);
      setLedger(json.ledger || null);
      // Seed every editable field with the current metafield value.
      const seeded: Record<string, string> = {};
      for (const item of json.items || []) {
        if (item.productId == null) continue;
        for (const type of ["top", "bottom"] as const) {
          for (const size of Object.keys(item.stock[type] || {})) {
            seeded[`${item.handle}|${type}|${size}`] = String(item.stock[type][size]);
          }
        }
      }
      setCounts(seeded);
      setAddedRows({});
    } catch {
      setWarnings(["Failed to load stock"]);
      setItems([]);
    } finally {
      setLoading(false);
    }
  }, [orderId, handles]);

  useEffect(() => {
    if (open) {
      void loadPreview();
    }
  }, [open, loadPreview]);

  const rowsFor = (item: PreviewItem, type: "top" | "bottom") => {
    const sizes = Object.keys(item.stock[type]).sort(sortSizes);
    // Sizes hinted by the order but absent from the map still get a row
    // (current 0) so the user can set them.
    for (const hint of hints.filter((h) => h.handle === item.handle && h.type === type)) {
      if (!sizes.includes(hint.size)) sizes.push(hint.size);
    }
    return sizes.sort(sortSizes);
  };

  const buildUpdates = (): {
    updates: Array<{ handle: string; top?: Record<string, number>; bottom?: Record<string, number> }>;
    errors: string[];
  } => {
    const updates: Array<{ handle: string; top?: Record<string, number>; bottom?: Record<string, number> }> = [];
    const errors: string[] = [];
    for (const item of items) {
      if (item.productId == null) continue;
      const top: Record<string, number> = {};
      const bottom: Record<string, number> = {};
      let changed = false;

      const readCount = (type: "top" | "bottom", size: string, raw: string | undefined, label: string): number | null => {
        if (raw === undefined || raw.trim() === "") return null;
        const n = parseInt(raw, 10);
        if (!Number.isInteger(n) || n < 0 || n > 9999) {
          errors.push(`${item.handle} ${label}: "${raw}" is not a valid count`);
          return null;
        }
        const target = type === "top" ? top : bottom;
        target[size] = n;
        if (n !== (item.stock[type][size] ?? 0)) changed = true;
        return n;
      };

      for (const type of ["top", "bottom"] as const) {
        const label = type === "top" ? "Top" : "Bottom";
        for (const size of rowsFor(item, type)) {
          readCount(type, size, counts[`${item.handle}|${type}|${size}`], `${label} ${size}`);
        }
        // Manually added rows: blank size = dropped, filled size + invalid
        // count = error. Qualifier (sleeve/pattern) joins the key.
        for (const [key, row] of Object.entries(addedRows)) {
          const [rowHandle, rowType] = key.split("|");
          if (rowHandle !== item.handle || rowType !== type) continue;
          const size = row.size.trim();
          if (!size) continue;
          const mapKey = row.qualifier.trim() ? `${size} | ${row.qualifier.trim()}` : size;
          const n = parseInt(row.count, 10);
          if (!Number.isInteger(n) || n < 0 || n > 9999) {
            errors.push(`${item.handle} ${label} ${mapKey || "(new row)"}: "${row.count}" is not a valid count`);
            continue;
          }
          const target = type === "top" ? top : bottom;
          target[mapKey] = n;
          if (n !== (item.stock[type][mapKey] ?? 0)) changed = true;
        }
      }

      if (changed) updates.push({ handle: item.handle, top, bottom });
    }
    return { updates, errors };
  };

  const addRow = (handle: string, type: "top" | "bottom") => {
    const key = `${handle}|${type}|${crypto.randomUUID()}`;
    setAddedRows((prev) => ({
      ...prev,
      [key]: { size: "", qualifier: "", count: "" },
    }));
  };

  const removeRow = (key: string) => {
    setAddedRows((prev) => {
      const next = { ...prev };
      delete next[key];
      return next;
    });
  };

  const handleConfirm = async () => {
    if (beforeStock) {
      setConfirming(true);
      const pre = await beforeStock();
      if (!pre.ok) {
        setWarnings([pre.error || "Action failed"]);
        setConfirming(false);
        return;
      }
    }

    setConfirming(true);
    try {
      const { updates, errors } = buildUpdates();
      if (errors.length) {
        setWarnings(errors);
        return;
      }
      if (!updates.length) {
        onDone(null);
        onOpenChange(false);
        return;
      }
      const res = await fetch("/api/stock", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          updates,
          // Ad-hoc updates write metafields only — no order ledger.
          orderId: stockMode === "update" ? undefined : orderId,
          mode: orderId && stockMode !== "update" ? stockMode : undefined,
        }),
      });
      const json = await res.json();
      if (!json.success) {
        setWarnings([json.error || "Stock update failed"]);
        return;
      }
      onDone({ entries: json.entries || [], warnings: json.warnings || [] });
      onOpenChange(false);
    } catch {
      setWarnings(["Stock update failed"]);
    } finally {
      setConfirming(false);
    }
  };

  const hintFor = (handle: string, type: string, size: string): Hint | undefined =>
    hints.find((h) => h.handle === handle && h.type === type && h.size === size);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="bg-zinc-900 border-zinc-700 text-zinc-100 max-h-[85vh] overflow-y-auto max-w-2xl sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          {description && (
            <DialogDescription className="text-zinc-400">
              {description}
            </DialogDescription>
          )}
        </DialogHeader>

        {loading ? (
          <div className="flex items-center justify-center py-8 text-zinc-400">
            <Loader2 className="h-5 w-5 mr-2 animate-spin" />
            Loading stock…
          </div>
        ) : items.length === 0 ? (
          <p className="text-sm text-zinc-400 py-4">
            No products to show.
          </p>
        ) : (
          <div className="space-y-4">
            {ledger && !ledger.restoredAt && ledger.entries.length > 0 && (
              <div className="rounded-lg border border-blue-500/30 bg-blue-500/10 px-3 py-2.5">
                <p className="text-xs font-medium text-blue-300 mb-1">
                  Changed at booking ({ledger.bookedAt}):
                </p>
                <ul className="text-xs text-zinc-300 space-y-0.5">
                  {ledger.entries.map((e, i) => (
                    <li key={i}>
                      {e.handle} — {e.type === "top" ? "Top" : "Bottom"} {e.size}:{" "}
                      {e.from} → {e.to}
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {items.map((item) => (
              <div
                key={item.handle}
                className="rounded-lg border border-zinc-700/60 bg-zinc-800/40 px-4 py-3"
              >
                <div className="flex items-center gap-2 mb-2">
                  {STOREFRONT_URL ? (
                    <a
                      href={`https://${STOREFRONT_URL}/products/${item.handle}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-sm font-medium text-zinc-200 hover:text-blue-300 hover:underline inline-flex items-center gap-1"
                    >
                      {item.handle}
                      <ExternalLink className="h-3 w-3 text-zinc-500" />
                    </a>
                  ) : (
                    <span className="text-sm font-medium text-zinc-200">
                      {item.handle}
                    </span>
                  )}
                </div>

                {item.productId == null ? (
                  <p className="text-xs text-zinc-500">Product not found — skipped.</p>
                ) : readOnly && !item.hasReady ? (
                  <p className="text-xs text-amber-400 flex items-center gap-1.5">
                    <AlertTriangle className="h-3.5 w-3.5" />
                    No ready-stock metafields on this product — set them in AddProductTool first.
                  </p>
                ) : (
                  (["top", "bottom"] as const).map((type) => {
                    const sizes = rowsFor(item, type);
                    const rows = Object.entries(addedRows).filter(([key]) =>
                      key.startsWith(`${item.handle}|${type}|`)
                    );
                    if (!sizes.length && !rows.length && !item.hasReady) {
                      return (
                        <div key={type} className="mb-3 last:mb-0">
                          <p className="text-xs font-medium uppercase tracking-wider text-zinc-500 mb-1.5">
                            {type === "top" ? "Top sizes" : "Bottom sizes"}
                          </p>
                          <div className="flex items-center gap-2">
                            <span className="text-xs text-zinc-500">
                              No sizes tracked yet.
                            </span>
                            {!readOnly && (
                              <Button
                                variant="ghost"
                                size="sm"
                                className="h-6 px-2 text-xs text-blue-400 hover:text-blue-300"
                                onClick={() => addRow(item.handle, type)}
                              >
                                + Add size
                              </Button>
                            )}
                          </div>
                        </div>
                      );
                    }
                    return (
                      <div key={type} className="mb-3 last:mb-0">
                        <p className="text-xs font-medium uppercase tracking-wider text-zinc-500 mb-1.5">
                          {type === "top" ? "Top sizes" : "Bottom sizes"}
                        </p>
                        <div className="space-y-1">
                          {sizes.map((size) => {
                            const key = `${item.handle}|${type}|${size}`;
                            const hint = hintFor(item.handle, type, size);
                            const current = item.stock[type][size] ?? 0;
                            return (
                              <div key={size} className="flex items-center gap-3 flex-wrap">
                                <span className="text-sm text-zinc-300 w-12">{size}</span>
                                <span className="text-xs text-zinc-500 w-20">
                                  now: {current}
                                </span>
                                <Input
                                  type="number"
                                  min={0}
                                  value={counts[key] ?? ""}
                                  onChange={(e) =>
                                    setCounts((prev) => ({ ...prev, [key]: e.target.value }))
                                  }
                                  className="h-8 w-24 bg-zinc-800/60 border-zinc-600/60 text-zinc-200"
                                  placeholder="new qty"
                                />
                                {hint && (
                                  <span className="text-[11px] text-blue-300">
                                    order: ×{hint.qty}
                                  </span>
                                )}
                              </div>
                            );
                          })}
                          {rows.map(([key, row]) => (
                              <div key={key} className="flex items-center gap-2 flex-wrap">
                                <select
                                  value={row.size}
                                  onChange={(e) =>
                                    setAddedRows((prev) => ({
                                      ...prev,
                                      [key]: { ...prev[key], size: e.target.value },
                                    }))
                                  }
                                  className="h-8 w-20 rounded-md bg-zinc-800/60 border border-zinc-600/60 text-zinc-200 text-sm px-2"
                                >
                                  <option value="">size…</option>
                                  {SIZE_OPTIONS.map((s) => (
                                    <option key={s} value={s}>
                                      {s}
                                    </option>
                                  ))}
                                </select>
                                <select
                                  value={row.qualifier}
                                  onChange={(e) =>
                                    setAddedRows((prev) => ({
                                      ...prev,
                                      [key]: { ...prev[key], qualifier: e.target.value },
                                    }))
                                  }
                                  className="h-8 w-32 max-w-full rounded-md bg-zinc-800/60 border border-zinc-600/60 text-zinc-200 text-sm px-2"
                                >
                                  <option value="">
                                    {type === "top" ? "no sleeve" : "no pattern"}
                                  </option>
                                  {(type === "top" ? SLEEVE_OPTIONS : PATTERN_OPTIONS).map((o) => (
                                    <option key={o} value={o}>
                                      {o}
                                    </option>
                                  ))}
                                </select>
                                <Input
                                  type="number"
                                  min={0}
                                  value={row.count}
                                  onChange={(e) =>
                                    setAddedRows((prev) => ({
                                      ...prev,
                                      [key]: { ...prev[key], count: e.target.value },
                                    }))
                                  }
                                  placeholder="qty"
                                  className="h-8 w-20 bg-zinc-800/60 border-zinc-600/60 text-zinc-200"
                                />
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  className="h-7 px-1.5 text-zinc-500 hover:text-zinc-300"
                                  onClick={() => removeRow(key)}
                                >
                                  ✕
                                </Button>
                              </div>
                            ))}
                          {!readOnly && (
                            <Button
                              variant="ghost"
                              size="sm"
                              className="h-6 px-2 text-xs text-blue-400 hover:text-blue-300 self-start"
                              onClick={() => addRow(item.handle, type)}
                            >
                              + Add size
                            </Button>
                          )}
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            ))}
          </div>
        )}

        {warnings.length > 0 && (
          <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2">
            <ul className="text-xs text-amber-300 list-disc list-inside space-y-0.5">
              {warnings.map((w, i) => (
                <li key={i}>{w}</li>
              ))}
            </ul>
          </div>
        )}

        <div className="flex justify-end gap-2">
          <Button
            variant="outline"
            size="sm"
            className="border-zinc-600 text-zinc-300"
            disabled={confirming}
            onClick={() => onOpenChange(false)}
          >
            {readOnly ? "Close" : "Cancel"}
          </Button>
          {!readOnly && (
            <Button
              size="sm"
              className="bg-blue-600 hover:bg-blue-700 text-white"
              disabled={loading || confirming}
              onClick={handleConfirm}
            >
              {confirming && <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" />}
              {confirmLabel}
            </Button>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
