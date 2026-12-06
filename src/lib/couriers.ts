import { dtdcTrackingUrl } from "@/lib/dtdc";

/**
 * Registry of courier partners. `deepLink` builds a URL with the AWB
 * pre-filled; couriers whose portals don't support deep links fall back to
 * opening their tracking page (the number is entered there). Add a new
 * courier by appending an entry here — the dropdowns and links pick it up.
 */
export interface CourierOption {
  id: string;
  name: string;
  trackingPageUrl: string;
  deepLink?: (trackingNumber: string) => string;
}

export const COURIERS: CourierOption[] = [
  {
    id: "DTDC",
    name: "DTDC",
    trackingPageUrl: "https://www.dtdc.com/track-your-order/",
    deepLink: dtdcTrackingUrl,
  },
  {
    id: "Anjani",
    name: "Anjani",
    trackingPageUrl: "https://shreeanjani.co.in/tracking/",
    // Their SPA reads ?awb= on /tracking and pre-fills the docket number.
    deepLink: (n) =>
      `https://shreeanjani.co.in/tracking?awb=${encodeURIComponent(n)}`,
  },
  {
    id: "Tirupati",
    name: "Tirupati",
    trackingPageUrl: "https://www.shreetirupaticourier.net/",
  },
  {
    id: "Shree Maruti",
    name: "Shree Maruti",
    trackingPageUrl: "https://shreemaruti.com/track-shipment/",
  },
];

const COURIER_BY_ID = new Map(COURIERS.map((courier) => [courier.id, courier]));

/**
 * Look up a registry courier by name, case-insensitive. Returns null for
 * names we don't ship with (e.g. Shopify's "FedEx" on third-party labels) —
 * callers decide the fallback rather than trusting the raw name.
 */
export function findCourier(
  name: string | null | undefined
): CourierOption | null {
  if (!name) return null;
  const normalized = name.trim().toLowerCase();
  return (
    COURIERS.find((courier) => courier.id.toLowerCase() === normalized) ?? null
  );
}

/**
 * Couriers whose shipments can be status-polled via API. Only DTDC has an
 * integrated tracker — other couriers are link-only for now.
 */
export function isApiTrackedCourier(courierPartner: string): boolean {
  return courierPartner === "DTDC" || !courierPartner; // legacy rows predate the field
}

/**
 * Tracking URL for a shipment: the courier's deep link when one exists,
 * otherwise the courier's tracking page. Returns null for couriers with no
 * usable link (e.g. "Hand Delivery"), so callers can render plain text.
 * Legacy rows with a blank courier default to the DTDC deep link, matching
 * the pre-multi-courier behavior. A non-blank courier we don't recognize
 * gets no link rather than a wrong one.
 */
export function trackingUrlFor(
  courierPartner: string,
  trackingNumber: string
): string | null {
  if (courierPartner === "Hand Delivery") return null;
  if (!courierPartner) return dtdcTrackingUrl(trackingNumber);
  const courier = COURIER_BY_ID.get(courierPartner);
  if (!courier) return null;
  return courier.deepLink
    ? courier.deepLink(trackingNumber)
    : courier.trackingPageUrl;
}
