"use client";

import { Badge } from "@/components/ui/badge";
import { DeliveryStatus } from "@/lib/data/types";

const statusConfig: Record<
  DeliveryStatus,
  { className: string; label: string }
> = {
  Unfulfilled: {
    className: "bg-orange-500/15 text-orange-300 border-orange-500/40",
    label: "Unfulfilled",
  },
  Booked: {
    className: "bg-yellow-500/15 text-yellow-300 border-yellow-500/40",
    label: "Booked",
  },
  "Picked Up": {
    className: "bg-yellow-500/15 text-yellow-300 border-yellow-500/40",
    label: "Picked Up",
  },
  "In Transit": {
    className: "bg-blue-500/15 text-blue-300 border-blue-500/40",
    label: "In Transit",
  },
  "At Destination": {
    className: "bg-orange-500/15 text-orange-300 border-orange-500/40",
    label: "At Destination",
  },
  "Out for Delivery": {
    className: "bg-orange-500/15 text-orange-300 border-orange-500/40",
    label: "Out for Delivery",
  },
  Delivered: {
    className: "bg-green-500/15 text-green-300 border-green-500/40",
    label: "Delivered",
  },
  Undelivered: {
    className: "bg-red-500/15 text-red-300 border-red-500/40",
    label: "Undelivered",
  },
  RTO: {
    className: "bg-purple-500/15 text-purple-300 border-purple-500/40",
    label: "RTO",
  },
  "RTO Confirmed": {
    className: "bg-purple-500/15 text-purple-300 border-purple-500/40",
    label: "RTO Confirmed",
  },
  "RTO Received": {
    className: "bg-purple-500/15 text-purple-300 border-purple-500/40",
    label: "RTO Received",
  },
  "Return Initiated": {
    className: "bg-rose-500/15 text-rose-300 border-rose-500/40",
    label: "Return Initiated",
  },
  "Return Complete": {
    className: "bg-teal-500/15 text-teal-300 border-teal-500/40",
    label: "Return Complete",
  },
  "Video Received": {
    className: "bg-indigo-500/15 text-indigo-300 border-indigo-500/40",
    label: "Video Received",
  },
  "Product Received Back": {
    className: "bg-cyan-500/15 text-cyan-300 border-cyan-500/40",
    label: "Product Received Back",
  },
  Completed: {
    className: "bg-zinc-500/15 text-zinc-300 border-zinc-500/40",
    label: "Completed",
  },
  Cancelled: {
    className: "bg-red-500/15 text-red-300 border-red-500/40",
    label: "Cancelled",
  },
};

export function StatusBadge({ status }: { status: DeliveryStatus }) {
  const config = statusConfig[status] || statusConfig["Booked"];
  return (
    <Badge variant="outline" className={config.className}>
      {config.label}
    </Badge>
  );
}
