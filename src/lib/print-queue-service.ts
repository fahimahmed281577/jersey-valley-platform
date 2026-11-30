import "server-only";

import { sanitizeCsvCell } from "@/lib/customers-service";
import {
  isSupabaseConfigured,
  supabaseRestRequest,
} from "@/lib/supabase/server";

export type PrintQueueItem = {
  itemId: string;
  orderId: string;
  orderNumber: string;
  orderStatus: "Confirmed" | "Processing";
  productName: string;
  club: string;
  size: string;
  customName: string;
  customNumber: string;
  quantity: number;
  customerName: string;
  orderPhone: string;
  createdAt: string;
  hasCustomPrint: boolean;
};

type RawPrintQueueRow = {
  id: string;
  order_id: string;
  product_name_snapshot: string;
  club_snapshot: string;
  size: string;
  quantity: number;
  custom_name: string | null;
  custom_number: string | null;
  orders:
    | {
        id: string;
        order_number: string;
        status: string;
        customer_name: string;
        order_phone: string;
        created_at: string;
      }
    | Array<{
        id: string;
        order_number: string;
        status: string;
        customer_name: string;
        order_phone: string;
        created_at: string;
      }>
    | null;
};

export async function fetchPrintQueueItems(options?: {
  includeAllActive?: boolean;
}): Promise<
  | { ok: true; items: PrintQueueItem[] }
  | { ok: false; error: "ADMIN_DB_NOT_CONFIGURED" | "ADMIN_DB_UNAVAILABLE" }
> {
  if (!isSupabaseConfigured()) {
    return { ok: false, error: "ADMIN_DB_NOT_CONFIGURED" };
  }

  const query = [
    "select=id,order_id,product_name_snapshot,club_snapshot,size,quantity,custom_name,custom_number,orders!inner(id,order_number,status,customer_name,order_phone,created_at)",
    "orders.status=in.(Confirmed,Processing)",
    "order=id.desc",
    "limit=500",
  ].join("&");

  const res = await supabaseRestRequest<RawPrintQueueRow[]>(`order_items?${query}`);
  if (res.error || !Array.isArray(res.data)) {
    return { ok: false, error: "ADMIN_DB_UNAVAILABLE" };
  }

  const mapped: PrintQueueItem[] = [];
  for (const row of res.data) {
    const order = Array.isArray(row.orders) ? row.orders[0] : row.orders;
    if (!order) continue;
    if (order.status !== "Confirmed" && order.status !== "Processing") continue;

    const customName = (row.custom_name ?? "").trim().toUpperCase();
    const customNumber = (row.custom_number ?? "").trim();
    const hasCustomPrint = Boolean(customName || customNumber);

    if (!options?.includeAllActive && !hasCustomPrint) {
      continue;
    }

    mapped.push({
      itemId: row.id,
      orderId: order.id,
      orderNumber: order.order_number,
      orderStatus: order.status,
      productName: row.product_name_snapshot,
      club: row.club_snapshot,
      size: row.size,
      customName,
      customNumber,
      quantity: row.quantity,
      customerName: order.customer_name,
      orderPhone: order.order_phone,
      createdAt: order.created_at,
      hasCustomPrint,
    });
  }

  // Sort newest orders first, then orderNumber
  mapped.sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  return { ok: true, items: mapped };
}

export function buildPrintQueueCsv(items: readonly PrintQueueItem[]): string {
  const header = [
    "Order Ref",
    "Status",
    "Jersey Name",
    "Club",
    "Size",
    "Back Name",
    "Back Number",
    "Qty",
    "Customer Name",
    "Phone",
  ]
    .map(sanitizeCsvCell)
    .join(",");

  const rows = items.map((item) =>
    [
      item.orderNumber,
      item.orderStatus,
      item.productName,
      item.club,
      item.size,
      item.customName || "—",
      item.customNumber || "—",
      String(item.quantity),
      item.customerName,
      item.orderPhone,
    ]
      .map(sanitizeCsvCell)
      .join(","),
  );

  return [header, ...rows].join("\r\n");
}
