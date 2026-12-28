import {
  getProductReadyStock,
  setProductReadyStock,
  type ReadyStock,
} from "./shopify";
import type { StockLedger, StockLedgerEntry } from "./data/types";

// Ready-stock flow shared by parcel booking, RTO restore and influencer
// shipments. The user always edits absolute counts themselves — nothing here
// auto-increments or auto-deducts; the ledger only records the diff that
// happened because of what the user typed.

export interface StockPreviewItem {
  handle: string;
  productId: number | null; // null = handle matched no product
  stock: ReadyStock;
  hasReady: boolean; // product carries the ready-size metafields
}

export interface StockHint {
  handle: string;
  type: "top" | "bottom";
  size: string;
  qty: number;
}

export interface StockUpdate {
  handle: string;
  top?: Record<string, number>;
  bottom?: Record<string, number>;
}

export interface StockApplyResult {
  entries: StockLedgerEntry[];
  warnings: string[];
}

// Line items carry sizes as option names like "Top Size: 4XL". Underscore-prefixed
// internal attributes are already dropped upstream; here we pick the size ones.
export function hintsFromLineItems(
  lineItems: Array<{
    productHandle: string;
    quantity: number;
    options: Array<{ name: string; value: string }>;
  }>
): StockHint[] {
  const hints: StockHint[] = [];
  for (const li of lineItems) {
    if (!li.productHandle) continue;
    for (const opt of li.options || []) {
      let type: "top" | "bottom" | null = null;
      if (/top\s*size/i.test(opt.name)) type = "top";
      else if (/bottom\s*size/i.test(opt.name)) type = "bottom";
      if (!type || !opt.value?.trim()) continue;
      hints.push({
        handle: li.productHandle,
        type,
        size: opt.value.trim(),
        qty: li.quantity,
      });
    }
  }
  return hints;
}

export async function buildStockPreview(handles: string[]): Promise<{
  items: StockPreviewItem[];
  warnings: string[];
}> {
  const unique = [...new Set(handles.filter(Boolean))];
  const items: StockPreviewItem[] = [];
  const warnings: string[] = [];
  await Promise.all(
    unique.map(async (handle) => {
      try {
        const product = await getProductReadyStock(handle);
        if (!product) {
          warnings.push(`Product not found for ${handle}`);
          items.push({
            handle,
            productId: null,
            stock: { top: {}, bottom: {} },
            hasReady: false,
          });
        } else {
          items.push({
            handle,
            productId: product.productId,
            stock: product.stock,
            hasReady: product.hasReady,
          });
        }
      } catch (err) {
        warnings.push(
          `Stock lookup failed for ${handle}: ${err instanceof Error ? err.message : "unknown error"}`
        );
        items.push({
          handle,
          productId: null,
          stock: { top: {}, bottom: {} },
          hasReady: false,
        });
      }
    })
  );
  return { items, warnings };
}

// Returns undefined when the caller omitted the map, null on invalid input.
function parseCounts(
  raw: Record<string, unknown> | undefined
): Record<string, number> | null | undefined {
  if (raw === undefined) return undefined;
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const map: Record<string, number> = {};
  for (const [size, qty] of Object.entries(raw)) {
    if (!size?.trim()) continue;
    const n = typeof qty === "number" ? qty : parseInt(String(qty), 10);
    if (!Number.isInteger(n) || n < 0) return null;
    map[size.trim()] = n;
  }
  return map;
}

// Writes only sizes whose value the user actually changed, computing the ledger
// diff from the live metafield values read at write time.
export async function applyStockUpdates(
  updates: StockUpdate[]
): Promise<StockApplyResult> {
  const entries: StockLedgerEntry[] = [];
  const warnings: string[] = [];

  for (const update of updates) {
    const top = parseCounts(update.top);
    const bottom = parseCounts(update.bottom);
    if (top === null || bottom === null) {
      warnings.push(`${update.handle}: invalid counts (must be whole numbers ≥ 0)`);
      continue;
    }

    const product = await getProductReadyStock(update.handle);
    if (!product) {
      warnings.push(`${update.handle}: product not found, stock not updated`);
      continue;
    }

    const next: ReadyStock = { top: { ...product.stock.top }, bottom: { ...product.stock.bottom } };
    let changed = false;
    for (const [type, map] of [["top", top], ["bottom", bottom]] as const) {
      if (map === undefined) continue;
      for (const [size, qty] of Object.entries(map)) {
        const from = product.stock[type][size] ?? 0;
        if (from === qty) continue;
        next[type][size] = qty;
        entries.push({ handle: update.handle, type, size, from, to: qty });
        changed = true;
      }
    }

    // Zero = "drop the size" — same convention as the AddProductTool
    // ready-stock editor, so stored maps never carry zero entries. Dropping
    // a stale zero counts as a change so the cleanup write actually runs.
    let droppedZero = false;
    for (const type of ["top", "bottom"] as const) {
      for (const [size, qty] of Object.entries(next[type])) {
        if (!qty) {
          delete next[type][size];
          droppedZero = true;
        }
      }
    }

    if (!changed && !droppedZero) continue;
    try {
      await setProductReadyStock(product.productId, next);
    } catch (err) {
      warnings.push(
        `${update.handle}: Shopify write failed: ${err instanceof Error ? err.message : "unknown error"}`
      );
    }
  }

  return { entries, warnings };
}

export function ledgerFromEntries(entries: StockLedgerEntry[]): StockLedger | null {
  if (!entries.length) return null;
  return {
    bookedAt: new Date().toISOString().split("T")[0],
    entries,
  };
}
