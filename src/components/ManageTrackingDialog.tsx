"use client";

import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Switch } from "@/components/ui/switch";
import { AlertTriangle, Check, Loader2, Plus, X } from "lucide-react";
import { TrackingLink } from "./TrackingLink";
import { COURIERS } from "@/lib/couriers";
import type { ExtraTracking, Order } from "@/lib/data/types";

interface ManageTrackingDialogProps {
  order: Order | null;
  onOpenChange: (open: boolean) => void;
  /** Called after every successful write so the parent can reload orders. */
  onUpdated: () => void;
}

function CourierSelect({
  value,
  onChange,
  id,
}: {
  value: string;
  onChange: (v: string) => void;
  id?: string;
}) {
  return (
    <Select value={value} onValueChange={(v) => onChange(v ?? "DTDC")}>
      <SelectTrigger
        id={id}
        className="h-9 w-36 shrink-0 bg-zinc-800/80 border-zinc-700/60 text-zinc-300 [&_svg]:text-zinc-400"
      >
        <SelectValue />
      </SelectTrigger>
      <SelectContent className="bg-zinc-900 border-zinc-700/60 text-zinc-300">
        {COURIERS.map((c) => (
          <SelectItem
            key={c.id}
            value={c.id}
            className="focus:bg-zinc-800 focus:text-zinc-100"
          >
            {c.name}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

/**
 * "Edit Tracking" dialog (opened from the 3-dots menu on a tracking number):
 * correct a wrongly typed primary tracking number / courier, and add or
 * remove extra AWBs on the same order.
 */
export function ManageTrackingDialog({
  order,
  onOpenChange,
  onUpdated,
}: ManageTrackingDialogProps) {
  // Local draft of the primary number + courier, prefilled from the order.
  const [tracking, setTracking] = useState("");
  const [courier, setCourier] = useState("DTDC");
  // Draft of the extra AWB list; each write PATCHes the whole list.
  const [extras, setExtras] = useState<ExtraTracking[]>([]);
  const [newNumber, setNewNumber] = useState("");
  const [newCourier, setNewCourier] = useState("DTDC");
  const [notifyCustomer, setNotifyCustomer] = useState(false);
  const [saving, setSaving] = useState<string | null>(null);
  const [error, setError] = useState("");
  // Set when the Shopify push failed after a save; keeps Save enabled so the
  // push can be retried even though the drafts already match the saved values.
  const [shopifyRetry, setShopifyRetry] = useState(false);
  // Reset the form only when a different order is opened — otherwise a parent
  // reload after a save would wipe the "Shopify update failed" banner.
  const lastOrderIdRef = useRef<string | null>(null);

  useEffect(() => {
    if (order && order.id !== lastOrderIdRef.current) {
      lastOrderIdRef.current = order.id;
      setTracking(order.trackingNumber);
      setCourier(order.courierPartner || "DTDC");
      setExtras(order.extraTracking || []);
      setNewNumber("");
      setNewCourier("DTDC");
      setNotifyCustomer(false);
      setSaving(null);
      setError("");
      setShopifyRetry(false);
    }
  }, [order]);

  const patch = async (
    body: Record<string, unknown>,
    loadingKey: string
  ): Promise<boolean> => {
    if (!order) return false;
    setSaving(loadingKey);
    setError("");
    try {
      const res = await fetch(`/api/orders/${order.id}/tracking-info`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const result = await res.json();
      if (!result.success) {
        setError(result.error || "Update failed");
        return false;
      }
      return true;
    } catch {
      setError("Network error");
      return false;
    } finally {
      setSaving(null);
    }
  };

  if (!order) return null;

  const numberChanged = tracking.trim() !== order.trackingNumber;

  const handleSavePrimary = async () => {
    setSaving("primary");
    setError("");
    try {
      const res = await fetch(`/api/orders/${order.id}/tracking-info`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          trackingNumber: tracking.trim(),
          courierPartner: courier,
          notifyCustomer,
        }),
      });
      const result = await res.json();
      if (!result.success) {
        setError(result.error || "Update failed");
        return;
      }
      if (result.shopifyError) {
        // Tool + Notion updated; only the Shopify fulfillment push failed.
        setError(
          `Saved, but Shopify update failed: ${result.shopifyError}. Press Save Changes to retry.`
        );
        setShopifyRetry(true);
        onUpdated();
        return;
      }
      onUpdated();
      onOpenChange(false);
      onUpdated();
      onOpenChange(false);
    } catch {
      setError("Network error");
    } finally {
      setSaving(null);
    }
  };

  const handleRemoveExtra = async (index: number) => {
    const next = extras.filter((_, i) => i !== index);
    const ok = await patch({ extraTracking: next }, `remove-${index}`);
    if (ok) {
      setExtras(next);
      onUpdated();
    }
  };

  const handleAddExtra = async () => {
    const number = newNumber.trim();
    if (!number) return;
    const next = [...extras, { number, courier: newCourier }];
    const ok = await patch({ extraTracking: next }, "add");
    if (ok) {
      setExtras(next);
      setNewNumber("");
      setNewCourier("DTDC");
      onUpdated();
    }
  };

  return (
    <Dialog open={!!order} onOpenChange={onOpenChange}>
      <DialogContent
        className="bg-zinc-900 ring-zinc-700/60 border-0 max-w-lg p-0 gap-0 overflow-hidden text-zinc-200"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 pt-4 pb-3.5 border-b border-zinc-800/80">
          <DialogHeader className="gap-1.5">
            <DialogTitle className="text-zinc-100 text-sm font-medium flex items-center gap-2">
              Edit Tracking
              <span className="text-[10px] text-zinc-400 border border-zinc-700/60 bg-zinc-800/60 rounded px-1.5 py-0.5 font-normal">
                #{order.orderNumber}
              </span>
            </DialogTitle>
            <DialogDescription className="text-xs text-zinc-400 leading-relaxed">
              Fix a wrong tracking number or courier, or add another AWB for a
              split shipment.
            </DialogDescription>
          </DialogHeader>
        </div>

        {/* Body */}
        <div className="px-5 py-4 space-y-5 max-h-[65vh] overflow-y-auto">
          {error && (
            <div className="flex items-start gap-2 text-xs text-red-300 border border-red-500/30 bg-red-500/10 rounded-md px-3 py-2">
              <AlertTriangle className="h-3.5 w-3.5 mt-0.5 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {/* Primary tracking number */}
          <section className="space-y-2">
            <p className="text-[11px] font-medium uppercase tracking-wider text-zinc-400">
              Tracking number
            </p>
            <div className="flex items-center gap-2">
              <CourierSelect value={courier} onChange={setCourier} />
              <Input
                value={tracking}
                onChange={(e) => setTracking(e.target.value)}
                spellCheck={false}
                className="h-9 bg-zinc-800/80 border-zinc-700/60 text-zinc-100 flex-1 font-mono text-sm"
              />
            </div>
            {numberChanged && (
              <p className="flex items-start gap-1.5 text-[11px] text-amber-400/90 leading-relaxed">
                <AlertTriangle className="h-3 w-3 mt-0.5 shrink-0" />
                Changing the number resets delivery status to Booked and clears
                its synced timeline.
              </p>
            )}
          </section>

          {/* Additional tracking numbers */}
          <section className="space-y-2">
            <div className="flex items-center justify-between">
              <p className="text-[11px] font-medium uppercase tracking-wider text-zinc-400">
                Additional tracking numbers
              </p>
              {extras.length > 0 && (
                <span className="text-[10px] text-zinc-400 border border-zinc-700/60 rounded-full px-1.5">
                  {extras.length}
                </span>
              )}
            </div>

            {extras.length === 0 && (
              <p className="text-xs text-zinc-400">
                None — add one if this order shipped in multiple parcels.
              </p>
            )}

            {extras.length > 0 && (
              <div className="rounded-lg border border-zinc-800/80 divide-y divide-zinc-800/80 overflow-hidden">
                {extras.map((extra, index) => (
                  <div
                    key={extra.number}
                    className="flex items-center gap-2 px-3 py-2 text-sm bg-zinc-900"
                  >
                    <span className="text-[10px] text-zinc-400 border border-zinc-700/60 bg-zinc-800/60 rounded px-1.5 py-0.5 shrink-0">
                      {extra.courier}
                    </span>
                    <TrackingLink
                      courierPartner={extra.courier}
                      trackingNumber={extra.number}
                      className="text-zinc-300 hover:text-white underline underline-offset-2 decoration-zinc-400 truncate font-mono text-[13px]"
                    />
                    <Button
                      size="sm"
                      variant="ghost"
                      className="ml-auto h-6 w-6 p-0 text-zinc-400 hover:text-red-400 hover:bg-red-500/10 shrink-0"
                      disabled={saving !== null}
                      onClick={() => handleRemoveExtra(index)}
                    >
                      {saving === `remove-${index}` ? (
                        <Loader2 className="h-3 w-3 animate-spin" />
                      ) : (
                        <X className="h-3.5 w-3.5" />
                      )}
                    </Button>
                  </div>
                ))}
              </div>
            )}

            <div className="flex items-center gap-2 pt-0.5">
              <CourierSelect
                value={newCourier}
                onChange={setNewCourier}
              />
              <Input
                placeholder="Add another tracking number"
                value={newNumber}
                onChange={(e) => setNewNumber(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") handleAddExtra();
                }}
                spellCheck={false}
                className="h-9 bg-zinc-800/80 border-zinc-700/60 text-zinc-100 flex-1 font-mono text-sm"
              />
              <Button
                size="sm"
                variant="outline"
                className="h-9 shrink-0 border-zinc-700/60 text-zinc-300 hover:bg-zinc-800 bg-transparent"
                disabled={!newNumber.trim() || saving !== null}
                onClick={handleAddExtra}
              >
                {saving === "add" ? (
                  <Loader2 className="h-3.5 w-3.5 mr-1 animate-spin" />
                ) : (
                  <Plus className="h-3.5 w-3.5 mr-1" />
                )}
                Add
              </Button>
            </div>
          </section>
        </div>

        {/* Footer */}
        <div className="px-5 py-3.5 border-t border-zinc-800/80 bg-zinc-900/60 flex items-center justify-between gap-4">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <Switch
                id="notify-customer"
                checked={notifyCustomer}
                onCheckedChange={(v) => setNotifyCustomer(v === true)}
                className="data-checked:bg-blue-600 data-unchecked:bg-zinc-700"
              />
              <label
                htmlFor="notify-customer"
                className="text-xs text-zinc-300 cursor-pointer select-none whitespace-nowrap"
              >
                Notify customer
              </label>
            </div>
            <p className="text-[10px] text-zinc-400 mt-1 leading-snug">
              Shopify always gets the new number. This also re-sends its
              shipping email to the customer
            </p>
          </div>
          <Button
            size="sm"
            className="bg-blue-600 hover:bg-blue-700 text-white shrink-0"
            disabled={
              !tracking.trim() ||
              saving === "primary" ||
              (!numberChanged &&
                courier === (order.courierPartner || "DTDC") &&
                !shopifyRetry)
            }
            onClick={handleSavePrimary}
          >
            {saving === "primary" ? (
              <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" />
            ) : (
              <Check className="h-3.5 w-3.5 mr-1.5" />
            )}
            Save Changes
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
