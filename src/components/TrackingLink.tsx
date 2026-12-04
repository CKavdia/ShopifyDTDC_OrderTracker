import { trackingUrlFor } from "@/lib/couriers";

interface TrackingLinkProps {
  courierPartner: string;
  trackingNumber: string;
  className?: string;
}

/**
 * Tracking number rendered as a link to the courier's tracker; falls back to
 * plain text when the courier has no link (e.g. "Hand Delivery").
 */
export function TrackingLink({
  courierPartner,
  trackingNumber,
  className,
}: TrackingLinkProps) {
  const href = trackingUrlFor(courierPartner, trackingNumber);
  if (!href) {
    return <span className={className}>{trackingNumber}</span>;
  }
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className={className}
    >
      {trackingNumber}
    </a>
  );
}
