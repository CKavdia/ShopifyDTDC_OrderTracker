"use client";

import { useState, useEffect, useCallback, Fragment } from "react";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { StatusBadge } from "./StatusBadge";
import { TrackingLink } from "./TrackingLink";
import { TrackingTimeline } from "./TrackingTimeline";
import { COURIERS } from "@/lib/couriers";
import type { WholesaleShipment } from "@/lib/data/types";
import {
  ChevronDown,
  ChevronRight,
  Plus,
  Search,
  RefreshCw,
  Pencil,
  MessageCircle,
  Loader2,
  MapPin,
  Phone,
  Package,
  StickyNote,
  Weight,
  Check,
  Truck,
  Plane,
  IndianRupee,
} from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

function normalizeWhatsAppPhone(raw: string): string {
  let phone = raw.replace(/\D/g, "");
  if (phone.length === 11 && phone.startsWith("0")) phone = phone.slice(1);
  if (phone.length === 10) phone = `91${phone}`;
  return phone;
}

function buildWhatsAppUrl(phone: string, message: string): string {
  const url = new URL("https://web.whatsapp.com/send");
  url.searchParams.set("phone", phone);
  url.searchParams.set("text", message);
  return url.toString();
}

// kg <-> grams: stored in grams, edited in kg.
function gramsToKg(grams: number): string {
  if (!grams || grams <= 0) return "";
  return String(grams / 1000);
}

export function WholesaleSection() {
  const [shipments, setShipments] = useState<WholesaleShipment[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [hideDelivered, setHideDelivered] = useState(true);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [refreshingAll, setRefreshingAll] = useState(false);
  const [refreshingId, setRefreshingId] = useState<string | null>(null);
  const [addOpen, setAddOpen] = useState(false);
  const [editTrackingId, setEditTrackingId] = useState<string | null>(null);
  const [remarkId, setRemarkId] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/wholesale");
      const data = await res.json();
      if (data.success) setShipments(data.shipments);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const filtered = shipments.filter((s) => {
    if (hideDelivered &&
      (s.deliveryStatus === "Delivered" || s.deliveryStatus === "Cancelled" || s.deliveryStatus === "RTO Received")) {
      return false;
    }
    if (!search.trim()) return true;
    const q = search.toLowerCase();
    return (
      s.customerName.toLowerCase().includes(q) ||
      s.customerPhone.includes(q) ||
      s.trackingNumber.toLowerCase().includes(q) ||
      s.destinationCity.toLowerCase().includes(q) ||
      s.destinationPincode.includes(q)
    );
  });

  async function refreshAll() {
    setRefreshingAll(true);
    try {
      await fetch("/api/wholesale/refresh", { method: "POST" });
      await load();
    } finally {
      setRefreshingAll(false);
    }
  }

  async function refreshOne(id: string) {
    setRefreshingId(id);
    try {
      await fetch(`/api/wholesale/${id}/refresh`, { method: "POST" });
      await load();
    } finally {
      setRefreshingId(null);
    }
  }

  function openWhatsApp(s: WholesaleShipment, followUp: boolean) {
    const phone = normalizeWhatsAppPhone(s.customerPhone);
    if (!phone) return;
    const E = {
      wave: String.fromCodePoint(0x1F44B),
      box: String.fromCodePoint(0x1F4E6),
      pin: String.fromCodePoint(0x1F4CD),
      check: String.fromCodePoint(0x2705),
    };
    const lines = [
      `${E.wave} Hello ${s.customerName.split(" ")[0]},`,
      "",
      `Your wholesale order ${E.box} has shipped!`,
      "",
      `Tracking No: ${s.trackingNumber}`,
      `Courier: ${s.courierPartner}`,
      `Track here: https://www.dtdc.in/tracking/tracking_results.asp?TrkType02=awb&strAWBNo=${s.trackingNumber}`,
      "",
      `Delivering to: ${E.pin} ${s.destinationCity}`,
      "",
      "Thank you for your order!",
    ];
    window.open(buildWhatsAppUrl(phone, lines.join("\n")), "_blank");
    fetch(`/api/wholesale/${s.id}/whatsapp-status`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: followUp ? "followUp" : "markSent" }),
    }).then(() => load());
  }

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="flex flex-wrap items-center gap-3">
        <h2 className="text-lg font-semibold text-zinc-100 flex items-center gap-2">
          <Package className="h-5 w-5 text-zinc-400" />
          Wholesale Shipments
          <span className="text-sm font-normal text-zinc-400">({filtered.length})</span>
        </h2>
        <div className="flex-1" />
        <div className="relative">
          <Search className="absolute left-2 top-1/2 -translate-y-1/2 h-4 w-4 text-zinc-400" />
          <Input
            placeholder="Search name, phone, AWB, cityâ€¦"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="pl-8 w-64 h-9 bg-zinc-900 border-zinc-700 text-zinc-200"
          />
        </div>
        <Button
          variant="outline"
          size="sm"
          onClick={refreshAll}
          disabled={refreshingAll}
          className="border-zinc-700 text-zinc-300"
        >
          {refreshingAll ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
          Refresh All
        </Button>
        <Button size="sm" onClick={() => setAddOpen(true)} className="bg-blue-600 hover:bg-blue-700 text-white">
          <Plus className="h-4 w-4" />
          Add Shipment
        </Button>
      </div>

      {/* Table */}
      <div className="rounded-lg border border-zinc-700/60 bg-zinc-900 overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow className="border-zinc-700/60 hover:bg-transparent">
              <TableHead className="w-8" />
              <TableHead className="text-zinc-400">Customer</TableHead>
              <TableHead className="text-zinc-400">Destination</TableHead>
              <TableHead className="text-zinc-400">AWB</TableHead>
              <TableHead className="text-zinc-400">Weight</TableHead>
              <TableHead className="text-zinc-400">Mode</TableHead>
              <TableHead className="text-zinc-400">Freight Paid</TableHead>
              <TableHead className="text-zinc-400">Status</TableHead>
              <TableHead className="text-zinc-400">Actions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {loading ? (
              <TableRow>
                <TableCell colSpan={9} className="text-center py-10 text-zinc-400">
                  <Loader2 className="h-5 w-5 animate-spin mx-auto" />
                </TableCell>
              </TableRow>
            ) : filtered.length === 0 ? (
              <TableRow>
                <TableCell colSpan={9} className="text-center py-10 text-zinc-400">
                  No wholesale shipments yet. Click "Add Shipment" to create one.
                </TableCell>
              </TableRow>
            ) : (
              filtered.map((s) => (
                <Fragment key={s.id}>
                  <TableRow className="border-zinc-700/60 hover:bg-zinc-900/50">
                    <TableCell>
                      <button
                        onClick={() => setExpandedId(expandedId === s.id ? null : s.id)}
                        className="text-zinc-400 hover:text-zinc-300"
                      >
                        {expandedId === s.id ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
                      </button>
                    </TableCell>
                    <TableCell>
                      <div className="font-medium text-zinc-200">{s.customerName}</div>
                      <div className="text-xs text-zinc-400 flex items-center gap-1">
                        <Phone className="h-3 w-3" />{s.customerPhone || "â€”"}
                      </div>
                    </TableCell>
                    <TableCell>
                      <div className="text-sm text-zinc-300 flex items-center gap-1">
                        <MapPin className="h-3 w-3 text-zinc-400" />{s.destinationCity || "â€”"}
                      </div>
                      <div className="text-xs text-zinc-400">{s.destinationPincode}</div>
                    </TableCell>
                    <TableCell>
                      {s.trackingNumber ? (
                        <TrackingLink
                          courierPartner={s.courierPartner}
                          trackingNumber={s.trackingNumber}
                          className="text-xs font-mono text-blue-400 hover:text-blue-300"
                        />
                      ) : (
                        <span className="text-xs text-zinc-400">Not assigned</span>
                      )}
                    </TableCell>
                    <TableCell>
                      <WholesaleWeightInput shipment={s} onSaved={load} />
                    </TableCell>
                    <TableCell>
                      <WholesaleModeToggle shipment={s} onSaved={load} />
                    </TableCell>
                    <TableCell>
                      <div className="flex items-center gap-1.5">
                        <Switch
                          checked={s.shippingChargePaid}
                          onCheckedChange={async (checked) => {
                            await fetch(`/api/wholesale/${s.id}/shipping-paid`, {
                              method: "PATCH",
                              headers: { "Content-Type": "application/json" },
                              body: JSON.stringify({ paid: checked }),
                            });
                            load();
                          }}
                        />
                        {s.shippingChargePaid && (
                          <IndianRupee className="h-3.5 w-3.5 text-emerald-400" />
                        )}
                      </div>
                    </TableCell>
                    <TableCell>
                      <StatusBadge status={s.deliveryStatus} />
                    </TableCell>
                    <TableCell>
                      <div className="flex items-center gap-1">
                        <Button
                          variant="ghost"
                          size="sm"
                          title="Refresh tracking"
                          onClick={() => refreshOne(s.id)}
                          disabled={!s.trackingNumber || refreshingId === s.id}
                        >
                          {refreshingId === s.id ? (
                            <Loader2 className="h-4 w-4 animate-spin" />
                          ) : (
                            <RefreshCw className="h-4 w-4" />
                          )}
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          title="Edit tracking number"
                          onClick={() => setEditTrackingId(s.id)}
                        >
                          <Pencil className="h-4 w-4" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          title={s.whatsappSent ? "Send WhatsApp follow-up" : "Send WhatsApp message"}
                          onClick={() => openWhatsApp(s, s.whatsappSent)}
                          disabled={!s.customerPhone}
                          className={s.whatsappSent ? "text-emerald-400" : ""}
                        >
                          {s.whatsappSent ? <Check className="h-4 w-4" /> : <MessageCircle className="h-4 w-4" />}
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          title="Add remark"
                          onClick={() => setRemarkId(s.id)}
                        >
                          <StickyNote className="h-4 w-4" />
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                  {expandedId === s.id && (
                    <TableRow className="border-zinc-700/60">
                      <TableCell colSpan={9} className="bg-zinc-900/40">
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                          <div className="space-y-2 text-sm">
                            <div className="text-zinc-400 font-medium mb-1">Shipment Details</div>
                            <div className="text-zinc-300"><span className="text-zinc-400">Address:</span> {s.shippingAddress || "â€”"}</div>
                            <div className="text-zinc-300"><span className="text-zinc-400">Created:</span> {s.createdAt || "â€”"}</div>
                            <div className="text-zinc-300"><span className="text-zinc-400">Expected:</span> {s.expectedDeliveryDate || "â€”"}</div>
                            <div className="text-zinc-300"><span className="text-zinc-400">Delivered:</span> {s.deliveredDate || "â€”"}</div>
                            <div className="text-zinc-300"><span className="text-zinc-400">Receiver:</span> {s.receiverName || "â€”"}</div>
                            {s.reasonDesc && (
                              <div className="text-red-300"><span className="text-zinc-400">Issue:</span> {s.reasonDesc}</div>
                            )}
                            <div className="pt-1">
                              <div className="text-zinc-400 font-medium mb-1">Remarks</div>
                              {s.remarks.length === 0 ? (
                                <div className="text-zinc-400 text-xs">No remarks</div>
                              ) : (
                                s.remarks.map((r, i) => (
                                  <div key={i} className="text-xs text-zinc-400">
                                    <span className="text-zinc-400">{r.date}:</span> {r.remark}
                                  </div>
                                ))
                              )}
                            </div>
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={() => setRemarkId(s.id)}
                              className="mt-1 border-zinc-700 text-zinc-300"
                            >
                              <StickyNote className="h-3 w-3" /> Add remark
                            </Button>
                          </div>
                          <TrackingTimeline events={s.trackingTimeline} />
                        </div>
                      </TableCell>
                    </TableRow>
                  )}
                </Fragment>
              ))
            )}
          </TableBody>
        </Table>
      </div>

      <AddShipmentDialog
        open={addOpen}
        onOpenChange={setAddOpen}
        onCreated={() => {
          setAddOpen(false);
          load();
        }}
      />
      {editTrackingId && (
        <EditTrackingDialog
          shipment={shipments.find((s) => s.id === editTrackingId)!}
          onClose={() => setEditTrackingId(null)}
          onSaved={load}
        />
      )}
      {remarkId && (
        <RemarkDialog
          shipment={shipments.find((s) => s.id === remarkId)!}
          onClose={() => setRemarkId(null)}
          onSaved={load}
        />
      )}
    </div>
  );
}

// Inline kg weight editor; saves PATCH /api/wholesale/[id]/weight.
function WholesaleWeightInput({
  shipment,
  onSaved,
}: {
  shipment: WholesaleShipment;
  onSaved: () => void;
}) {
  const [value, setValue] = useState(gramsToKg(shipment.weightGrams));
  const [saving, setSaving] = useState(false);

  async function save() {
    const kg = parseFloat(value);
    if (isNaN(kg) || kg < 0) return;
    if (kg * 1000 === shipment.weightGrams) return;
    setSaving(true);
    try {
      const res = await fetch(`/api/wholesale/${shipment.id}/weight`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ weightKg: kg }),
      });
      if (res.ok) onSaved();
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="relative">
      <Weight className="absolute left-2 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-zinc-400" />
      <Input
        type="number"
        step="0.1"
        min={0}
        placeholder="kg"
        value={value}
        onChange={(e) => setValue(e.target.value)}
        onBlur={save}
        onKeyDown={(e) => e.key === "Enter" && save()}
        className="w-[92px] h-8 pl-7 pr-6 text-xs bg-zinc-900 border-zinc-600/60 text-zinc-200 placeholder:text-zinc-400 [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
        disabled={saving}
      />
      <span className="absolute right-2 top-1/2 -translate-y-1/2 text-[10px] text-zinc-400 font-medium">
        kg
      </span>
      {saving && (
        <Loader2 className="absolute right-6 top-1/2 -translate-y-1/2 h-3 w-3 animate-spin text-zinc-400" />
      )}
    </div>
  );
}

// Air/Road toggle; wholesale defaults to Road (heavy parcels).
function WholesaleModeToggle({
  shipment,
  onSaved,
}: {
  shipment: WholesaleShipment;
  onSaved: () => void;
}) {
  const mode = shipment.shippingMode || "Road";
  return (
    <button
      onClick={async () => {
        await fetch(`/api/wholesale/${shipment.id}/shipping-mode`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ mode: mode === "Air" ? "Road" : "Air" }),
        });
        onSaved();
      }}
      title="Toggle Air / Road"
      className={`flex items-center gap-1 text-xs font-medium rounded px-1.5 py-1 border ${
        mode === "Air"
          ? "text-sky-300 bg-sky-500/10 border-sky-500/20"
          : "text-amber-300 bg-amber-500/10 border-amber-500/20"
      }`}
    >
      {mode === "Air" ? <Plane className="h-3 w-3" /> : <Truck className="h-3 w-3" />}
      {mode}
    </button>
  );
}

function WholesaleModeButtons({
  value,
  onChange,
}: {
  value: "Air" | "Road";
  onChange: (m: "Air" | "Road") => void;
}) {
  return (
    <div className="flex gap-1">
      {(["Air", "Road"] as const).map((m) => (
        <button
          key={m}
          type="button"
          onClick={() => onChange(m)}
          className={`flex items-center gap-1 text-xs font-medium rounded px-2 py-1 border transition-colors ${
            value === m
              ? m === "Air"
                ? "text-sky-300 bg-sky-500/15 border-sky-500/40"
                : "text-amber-300 bg-amber-500/15 border-amber-500/40"
              : "text-zinc-400 bg-transparent border-zinc-700 hover:text-zinc-300"
          }`}
        >
          {m === "Air" ? <Plane className="h-3 w-3" /> : <Truck className="h-3 w-3" />}
          {m}
        </button>
      ))}
    </div>
  );
}

function AddShipmentDialog({
  open,
  onOpenChange,
  onCreated,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCreated: () => void;
}) {
  const [form, setForm] = useState<{
    customerName: string;
    customerPhone: string;
    shippingAddress: string;
    destinationCity: string;
    destinationPincode: string;
    trackingNumber: string;
    weightKg: string;
    courierPartner: string;
    shippingMode: "Air" | "Road";
  }>({
    customerName: "",
    customerPhone: "",
    shippingAddress: "",
    destinationCity: "",
    destinationPincode: "",
    trackingNumber: "",
    weightKg: "",
    courierPartner: "DTDC",
    shippingMode: "Road",
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  async function submit() {
    if (!form.customerName.trim()) {
      setError("Customer name is required");
      return;
    }
    if (!form.weightKg || isNaN(parseFloat(form.weightKg))) {
      setError("Weight (kg) is required");
      return;
    }
    setSaving(true);
    setError("");
    try {
      const res = await fetch("/api/wholesale", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(form),
      });
      const data = await res.json();
      if (data.success) {
        setForm({
          customerName: "",
          customerPhone: "",
          shippingAddress: "",
          destinationCity: "",
          destinationPincode: "",
          trackingNumber: "",
          weightKg: "",
          courierPartner: "DTDC",
          shippingMode: "Road",
        });
        onCreated();
      } else {
        setError(data.error || "Failed to create shipment");
      }
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="bg-zinc-900 border-zinc-700/60 text-zinc-200 max-w-md">
        <DialogHeader>
          <DialogTitle className="text-zinc-100">Add Wholesale Shipment</DialogTitle>
        </DialogHeader>
        <div className="space-y-3">
          <Input placeholder="Customer name *" value={form.customerName}
            onChange={(e) => setForm({ ...form, customerName: e.target.value })}
            className="bg-zinc-800/60 border-zinc-600/60" />
          <Input placeholder="Phone number" value={form.customerPhone}
            onChange={(e) => setForm({ ...form, customerPhone: e.target.value })}
            className="bg-zinc-800/60 border-zinc-600/60" />
          <Input placeholder="Shipping address" value={form.shippingAddress}
            onChange={(e) => setForm({ ...form, shippingAddress: e.target.value })}
            className="bg-zinc-800/60 border-zinc-600/60" />
          <div className="grid grid-cols-2 gap-3">
            <Input placeholder="City" value={form.destinationCity}
              onChange={(e) => setForm({ ...form, destinationCity: e.target.value })}
              className="bg-zinc-800/60 border-zinc-600/60" />
            <Input placeholder="Pincode" value={form.destinationPincode}
              onChange={(e) => setForm({ ...form, destinationPincode: e.target.value })}
              className="bg-zinc-800/60 border-zinc-600/60" />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Input placeholder="AWB number" value={form.trackingNumber}
              onChange={(e) => setForm({ ...form, trackingNumber: e.target.value })}
              className="bg-zinc-800/60 border-zinc-600/60 font-mono" />
            <Input type="number" step="0.1" min={0} placeholder="Weight (kg) *"
              value={form.weightKg}
              onChange={(e) => setForm({ ...form, weightKg: e.target.value })}
              className="bg-zinc-800/60 border-zinc-600/60" />
          </div>
          <div className="flex items-center gap-2">
            <span className="text-xs text-zinc-400">Courier:</span>
            <Select value={form.courierPartner} onValueChange={(v) => v && setForm({ ...form, courierPartner: v })}>
              <SelectTrigger className="w-40 h-8 bg-zinc-800/60 border-zinc-600/60 text-zinc-300">
                <SelectValue />
              </SelectTrigger>
              <SelectContent className="bg-zinc-900 border-zinc-600/60 text-zinc-300">
                {COURIERS.map((c) => (
                  <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="flex items-center gap-2">
            <span className="text-xs text-zinc-400">Shipping mode:</span>
            <WholesaleModeButtons
              value={form.shippingMode}
              onChange={(m) => setForm({ ...form, shippingMode: m })}
            />
          </div>
          <p className="text-xs text-zinc-400">
            Payment: Prepaid (wholesale is never COD).
          </p>
          {error && <p className="text-xs text-red-400">{error}</p>}
          <div className="flex justify-end gap-2 pt-1">
            <Button variant="outline" onClick={() => onOpenChange(false)} className="border-zinc-700 text-zinc-300">
              Cancel
            </Button>
            <Button onClick={submit} disabled={saving} className="bg-blue-600 hover:bg-blue-700 text-white">
              {saving && <Loader2 className="h-4 w-4 animate-spin" />}
              Add Shipment
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function EditTrackingDialog({
  shipment,
  onClose,
  onSaved,
}: {
  shipment: WholesaleShipment;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [trackingNumber, setTrackingNumber] = useState(shipment.trackingNumber);
  const [courier, setCourier] = useState(shipment.courierPartner || "DTDC");
  const [saving, setSaving] = useState(false);

  async function submit() {
    setSaving(true);
    try {
      await fetch(`/api/wholesale/${shipment.id}/tracking`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ trackingNumber, courierPartner: courier }),
      });
      onSaved();
      onClose();
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="bg-zinc-900 border-zinc-700/60 text-zinc-200 max-w-sm">
        <DialogHeader>
          <DialogTitle className="text-zinc-100">Edit Tracking â€” {shipment.customerName}</DialogTitle>
        </DialogHeader>
        <div className="space-y-3">
          <Input
            placeholder="AWB number"
            value={trackingNumber}
            onChange={(e) => setTrackingNumber(e.target.value)}
            className="bg-zinc-800/60 border-zinc-600/60 font-mono"
          />
          <div className="flex items-center gap-2">
            <span className="text-xs text-zinc-400">Courier:</span>
            <Select value={courier} onValueChange={(v) => v && setCourier(v)}>
              <SelectTrigger className="w-40 h-8 bg-zinc-800/60 border-zinc-600/60 text-zinc-300">
                <SelectValue />
              </SelectTrigger>
              <SelectContent className="bg-zinc-900 border-zinc-600/60 text-zinc-300">
                {COURIERS.map((c) => (
                  <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={onClose} className="border-zinc-700 text-zinc-300">Cancel</Button>
            <Button onClick={submit} disabled={saving} className="bg-blue-600 hover:bg-blue-700 text-white">
              {saving && <Loader2 className="h-4 w-4 animate-spin" />}
              Save
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function RemarkDialog({
  shipment,
  onClose,
  onSaved,
}: {
  shipment: WholesaleShipment;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [remark, setRemark] = useState("");
  const [saving, setSaving] = useState(false);

  async function submit() {
    if (!remark.trim()) return;
    setSaving(true);
    try {
      await fetch(`/api/wholesale/${shipment.id}/remark`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ remark }),
      });
      onSaved();
      onClose();
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="bg-zinc-900 border-zinc-700/60 text-zinc-200 max-w-sm">
        <DialogHeader>
          <DialogTitle className="text-zinc-100">Add Remark â€” {shipment.customerName}</DialogTitle>
        </DialogHeader>
        <div className="space-y-3">
          {shipment.remarks.length > 0 && (
            <div className="space-y-1 max-h-32 overflow-y-auto">
              {shipment.remarks.map((r, i) => (
                <div key={i} className="text-xs text-zinc-400">
                  <span className="text-zinc-400">{r.date}:</span> {r.remark}
                </div>
              ))}
            </div>
          )}
          <Input
            placeholder="New remark"
            value={remark}
            onChange={(e) => setRemark(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && submit()}
            className="bg-zinc-800/60 border-zinc-600/60"
            autoFocus
          />
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={onClose} className="border-zinc-700 text-zinc-300">Cancel</Button>
            <Button onClick={submit} disabled={saving || !remark.trim()} className="bg-blue-600 hover:bg-blue-700 text-white">
              {saving && <Loader2 className="h-4 w-4 animate-spin" />}
              Add
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
