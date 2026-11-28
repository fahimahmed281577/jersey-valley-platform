import type { ProductSize } from "@/lib/brand";
import type { JerseyColourway } from "@/lib/concepts";
import type { DeliveryZone } from "@/lib/delivery";
import type { CustomPrintSpec } from "@/types/cart";

/**
 * Confirmed Order Lifecycle Statuses:
 * 1. "Order Placed" (Initial status when customer submits guest checkout — zero stock deducted)
 * 2. "Confirmed"    (Admin reviews & confirms order — atomic stock deduction occurs here)
 * 3. "Shipped"      (Dispatched for delivery)
 * 4. "Delivered"    (Handed over & Cash on Delivery collected)
 * 5. "Cancelled"    (Cancelled order)
 */
export type OrderStatus =
  | "Order Placed"
  | "Confirmed"
  | "Shipped"
  | "Delivered"
  | "Cancelled";

export type GuestCustomerDetails = {
  customerName: string;
  /** Confirmed order tracking identifier (`order_phone`), normalized to 01XXXXXXXXX */
  orderPhone: string;
  deliveryZone: DeliveryZone;
  deliveryAddress: string;
  deliveryNotes?: string;
};

export type OrderSubmissionItemInput = {
  productId: string;
  slug: string;
  size: ProductSize;
  quantity: number;
  customPrint?: CustomPrintSpec;
};

export type CreateOrderRequestPayload = {
  idempotencyKey: string;
  cartId: string;
   cartCreatedAt: number;
  cartExpiresAt: number;
  customer: GuestCustomerDetails;
  paymentMethod: "COD";
  items: OrderSubmissionItemInput[];
};

export type OrderLineReceipt = {
  lineKey: string;
  productId: string;
  slug: string;
  name: string;
  club: string;
  season: string;
  size: ProductSize;
  quantity: number;
  unitPriceBDT: number | null;
  lineSubtotalBDT: number | null;
  isConceptual: boolean;
  customPrint?: CustomPrintSpec;
  colourway: JerseyColourway;
};

export type OrderReceipt = {
  mode: "conceptual_demo" | "live_supabase";
  isDemonstrationPreview: boolean;
  orderNumber: string;
  idempotencyKey: string;
  status: OrderStatus;
  stockDeducted: boolean;
  stockPolicyNote: string;
  paymentMethod: "Cash on Delivery";
  createdAt: string;
  customer: {
    customerName: string;
    orderPhone: string;
    deliveryZone: DeliveryZone;
    deliveryZoneLabel: string;
    deliveryAddress: string;
    deliveryNotes?: string;
  };
  items: OrderLineReceipt[];
  totals: {
    itemCount: number;
    subtotalBDT: number | null;
    deliveryChargeBDT: number;
    totalBDT: number | null;
  };
};

export type TrackOrderRequestPayload = {
  orderNumber: string;
  orderPhone: string;
};

export type TrackOrderResponse = {
  found: boolean;
  mode: "conceptual_demo" | "live_supabase";
  order?: OrderReceipt;
  error?: string;
};
