/**
 * CONFIRMED DELIVERY ZONES & CHARGES — PHASE 4
 * ---------------------------------------------------------------------------
 * Confirmed Owner Decisions:
 *   - Inside Sylhet:  ৳70
 *   - Outside Sylhet: ৳120
 *   - Payment Method: Cash on Delivery (COD) only
 * Do not use Dhaka-specific delivery rules.
 */

export type DeliveryZone = "inside_sylhet" | "outside_sylhet";

export const DELIVERY_ZONES: readonly {
  id: DeliveryZone;
  label: string;
  chargeBDT: number;
  description: string;
}[] = [
  {
    id: "inside_sylhet",
    label: "Inside Sylhet",
    chargeBDT: 70,
    description: "Sylhet City Corporation & immediate metropolitan area — ৳70",
  },
  {
    id: "outside_sylhet",
    label: "Outside Sylhet",
    chargeBDT: 120,
    description: "Nationwide home delivery across Bangladesh outside Sylhet — ৳120",
  },
] as const;

export const DELIVERY_CHARGE_BY_ZONE: Record<DeliveryZone, number> = {
  inside_sylhet: 70,
  outside_sylhet: 120,
} as const;

export function isValidDeliveryZone(value: unknown): value is DeliveryZone {
  return value === "inside_sylhet" || value === "outside_sylhet";
}

export function getDeliveryChargeBDT(zone: DeliveryZone): number {
  return DELIVERY_CHARGE_BY_ZONE[zone];
}

export function getDeliveryZoneLabel(zone: DeliveryZone): string {
  return zone === "inside_sylhet" ? "Inside Sylhet" : "Outside Sylhet";
}
