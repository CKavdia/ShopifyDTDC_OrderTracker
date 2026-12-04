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
  },
  {
    id: "Tirupati",
    name: "Tirupati",
    trackingPageUrl: "http://shreetirupaticourier.net/",
  },
  {
    id: "Shree Maruti",
    name: "Shree Maruti",
    trackingPageUrl: "https://tracking.shreemaruti.com/",
  },
];

const COURIER_BY_ID = new Map(COURIERS.map((courier) => [courier.id, courier]));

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
 * Legacy rows with an unknown courier default to the DTDC deep link, matching
 * the pre-multi-courier behavior.
 */
export function trackingUrlFor(
  courierPartner: string,
  trackingNumber: string
): string | null {
  if (courierPartner === "Hand Delivery") return null;
  const courier = COURIER_BY_ID.get(courierPartner);
  if (!courier) return dtdcTrackingUrl(trackingNumber);
  return courier.deepLink
    ? courier.deepLink(trackingNumber)
    : courier.trackingPageUrl;
}
