import "server-only";

import type {
  CustomerDirectoryRecord,
  CustomerOrderSummary,
} from "@/lib/admin-permissions";
import { getDeliveryZoneLabel } from "@/lib/delivery";
import {
  isSupabaseConfigured,
  supabaseRestRequest,
} from "@/lib/supabase/server";

export type { CustomerDirectoryRecord, CustomerOrderSummary };

export type CustomersDirectoryResult = {
  ok: true;
  usingOrdersFallback: boolean;
  summary: {
    totalCustomers: number;
    repeatBuyers: number;
    newThisMonth: number;
  };
  customers: CustomerDirectoryRecord[];
  totalFiltered: number;
  page: number;
  pageSize: number;
  totalPages: number;
} | {
  ok: false;
  error: "ADMIN_DB_NOT_CONFIGURED" | "ADMIN_DB_UNAVAILABLE";
};

/**
 * Normalizes Bangladesh phone numbers (`017...`, `+88017...`, `88017...`)
 * into canonical `8801XXXXXXXXX` digits for customer deduplication & `wa.me` links.
 */
export function normalizeCustomerPhone(raw: string): string {
  const digits = (raw ?? "").replace(/\D/g, "");
  if (/^01[3-9]\d{8}$/.test(digits)) {
    return `88${digits}`;
  }
  if (/^8801[3-9]\d{8}$/.test(digits)) {
    return digits;
  }
  return digits.slice(0, 20);
}

/**
 * RFC-4180 CSV cell escaping + formula-injection neutralization
 * (prefixes leading `=`, `+`, `-`, `@`, `\t`, `\r` with `'`).
 */
export function sanitizeCsvCell(raw: unknown): string {
  const text = raw === null || raw === undefined ? "" : String(raw);
  const safe = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
  if (/[",\r\n]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export function buildCustomersCsv(
  customers: readonly CustomerDirectoryRecord[],
): string {
  const header = [
    "Full Name",
    "Phone",
    "Normalized Phone",
    "Address",
    "Area / Zone",
    "Total Orders",
    "Total Spent (BDT)",
    "Last Order At",
  ].join(",");

  const lines = customers.map((c) =>
    [
      sanitizeCsvCell(c.fullName),
      sanitizeCsvCell(c.phone),
      sanitizeCsvCell(c.phoneNormalized),
      sanitizeCsvCell(c.address),
      sanitizeCsvCell(c.city || c.district),
      sanitizeCsvCell(c.totalOrders),
      sanitizeCsvCell(c.totalSpentBDT),
      sanitizeCsvCell(c.lastOrderAt),
    ].join(","),
  );

  return [header, ...lines].join("\r\n");
}

/**
 * Resilient non-blocking customer directory upsert invoked after a live order
 * is created. Never throws or blocks checkout if `public.customers` is not yet
 * migrated.
 */
export async function upsertCustomerFromOrder(input: {
  orderId?: string | null;
  fullName: string;
  phone: string;
  address: string;
  deliveryZone: string;
  totalBDT: number;
  createdAt?: string;
}): Promise<void> {
  if (!isSupabaseConfigured()) return;
  try {
    const phoneNormalized = normalizeCustomerPhone(input.phone);
    if (phoneNormalized.length < 10) return;

    const city =
      input.deliveryZone === "inside_sylhet" ? "Sylhet" : "Outside Sylhet";
    const nowIso = input.createdAt ?? new Date().toISOString();

    // Check if customer already exists so we increment counts safely if trigger wasn't installed
    const existing = await supabaseRestRequest<
      Array<{ id: string; total_orders: number; total_spent_bdt: number; last_order_id?: string | null }>
    >(
      `customers?phone_normalized=eq.${encodeURIComponent(phoneNormalized)}&select=id,total_orders,total_spent_bdt,last_order_id&limit=1`,
      { quietMissingTable: true },
    );

    if (existing.error) {
      // Table not migrated yet (PGRST205) or mock test — silently skip
      return;
    }

    const row = Array.isArray(existing.data) ? existing.data[0] : undefined;
    // If Postgres trigger already synced this exact orderId, do not double-count!
    if (row && input.orderId && row.last_order_id === input.orderId) {
      return;
    }

    await supabaseRestRequest("customers?on_conflict=phone_normalized", {
      method: "POST",
      headers: {
        Prefer: "resolution=merge-duplicates,return=minimal",
      },
      quietMissingTable: true,
      body: JSON.stringify([
        {
          full_name: input.fullName.trim(),
          phone: input.phone.trim(),
          phone_normalized: phoneNormalized,
          address: input.address.trim(),
          city,
          district: input.deliveryZone,
          total_orders: row ? row.total_orders + 1 : 1,
          total_spent_bdt: row
            ? row.total_spent_bdt + Math.max(0, Math.round(input.totalBDT))
            : Math.max(0, Math.round(input.totalBDT)),
          last_order_id: input.orderId ?? null,
          last_order_at: nowIso,
          updated_at: new Date().toISOString(),
        },
      ]),
    });
  } catch {
    // Resilience guard: never break customer checkout
  }
}

type RawCustomerRow = {
  id: unknown;
  full_name: unknown;
  phone: unknown;
  phone_normalized: unknown;
  email?: unknown;
  address: unknown;
  city?: unknown;
  district?: unknown;
  total_orders: unknown;
  total_spent_bdt: unknown;
  last_order_id?: unknown;
  last_order_at: unknown;
  created_at: unknown;
};

type RawOrderHistoryRow = {
  id: unknown;
  order_number: unknown;
  customer_name: unknown;
  order_phone: unknown;
  delivery_zone: unknown;
  delivery_address: unknown;
  total_bdt: unknown;
  status: unknown;
  created_at: unknown;
};

export async function fetchCustomersDirectory(options: {
  q?: string;
  sort?: "newest" | "most_orders" | "highest_spend";
  page?: number;
  pageSize?: number;
} = {}): Promise<CustomersDirectoryResult> {
  if (!isSupabaseConfigured()) {
    return { ok: false, error: "ADMIN_DB_NOT_CONFIGURED" };
  }

  const pageSize = Math.min(200, Math.max(1, options.pageSize ?? 25));
  const requestedPage = Math.max(1, Math.floor(options.page ?? 1));
  const queryText = (options.q ?? "").trim().toLowerCase();
  const sort = options.sort ?? "newest";

  // Fetch recent orders (up to 1000) to attach per-customer order history AND power PGRST205 fallback
  const [customersRes, ordersRes] = await Promise.all([
    supabaseRestRequest<RawCustomerRow[]>(
      "customers?select=id,full_name,phone,phone_normalized,email,address,city,district,total_orders,total_spent_bdt,last_order_id,last_order_at,created_at&order=last_order_at.desc&limit=1000",
      { quietMissingTable: true },
    ),
    supabaseRestRequest<RawOrderHistoryRow[]>(
      "orders?select=id,order_number,customer_name,order_phone,delivery_zone,delivery_address,total_bdt,status,created_at&order=created_at.desc&limit=1000",
    ),
  ]);

  const ordersByNormPhone = new Map<string, CustomerOrderSummary[]>();
  const rawOrders = Array.isArray(ordersRes.data) ? ordersRes.data : [];

  for (const row of rawOrders) {
    const phone = typeof row.order_phone === "string" ? row.order_phone : "";
    const norm = normalizeCustomerPhone(phone);
    if (!norm) continue;
    const item: CustomerOrderSummary = {
      id: typeof row.id === "string" ? row.id : "",
      orderNumber: typeof row.order_number === "string" ? row.order_number : "",
      status: typeof row.status === "string" ? row.status : "Order Placed",
      totalBDT: typeof row.total_bdt === "number" ? row.total_bdt : 0,
      createdAt: typeof row.created_at === "string" ? row.created_at : "",
    };
    const list = ordersByNormPhone.get(norm) ?? [];
    list.push(item);
    ordersByNormPhone.set(norm, list);
  }

  let allCustomers: CustomerDirectoryRecord[] = [];
  let usingOrdersFallback = false;

  if (!customersRes.error && Array.isArray(customersRes.data)) {
    allCustomers = customersRes.data.map((r) => {
      const phone = typeof r.phone === "string" ? r.phone : "";
      const phoneNormalized =
        typeof r.phone_normalized === "string" && r.phone_normalized
          ? r.phone_normalized
          : normalizeCustomerPhone(phone);
      const district = typeof r.district === "string" ? r.district : "";
      const city =
        typeof r.city === "string" && r.city
          ? r.city
          : district === "inside_sylhet" || district === "outside_sylhet"
            ? getDeliveryZoneLabel(district)
            : district || "Bangladesh";

      return {
        id: typeof r.id === "string" ? r.id : phoneNormalized,
        fullName: typeof r.full_name === "string" ? r.full_name : "Customer",
        phone,
        phoneNormalized,
        email: typeof r.email === "string" ? r.email : null,
        address: typeof r.address === "string" ? r.address : "",
        city,
        district,
        totalOrders: typeof r.total_orders === "number" ? r.total_orders : 0,
        totalSpentBDT:
          typeof r.total_spent_bdt === "number" ? r.total_spent_bdt : 0,
        lastOrderId: typeof r.last_order_id === "string" ? r.last_order_id : null,
        lastOrderAt: typeof r.last_order_at === "string" ? r.last_order_at : "",
        createdAt: typeof r.created_at === "string" ? r.created_at : "",
        orders: ordersByNormPhone.get(phoneNormalized) ?? [],
      };
    });
  } else if (customersRes.postgrestCode === "PGRST205" && !ordersRes.error) {
    // Graceful PGRST205 fallback: aggregate unique customers directly from public.orders
    usingOrdersFallback = true;
    const byPhone = new Map<string, CustomerDirectoryRecord>();
    for (const row of rawOrders) {
      const phone = typeof row.order_phone === "string" ? row.order_phone.trim() : "";
      const norm = normalizeCustomerPhone(phone);
      if (!norm) continue;
      const total = typeof row.total_bdt === "number" ? row.total_bdt : 0;
      const status = typeof row.status === "string" ? row.status : "Order Placed";
      const spentAdd = status === "Cancelled" ? 0 : total;
      const zone = typeof row.delivery_zone === "string" ? row.delivery_zone : "";
      const createdAt = typeof row.created_at === "string" ? row.created_at : "";

      const existing = byPhone.get(norm);
      if (!existing) {
        byPhone.set(norm, {
          id: norm,
          fullName:
            typeof row.customer_name === "string" ? row.customer_name.trim() : "Customer",
          phone,
          phoneNormalized: norm,
          email: null,
          address:
            typeof row.delivery_address === "string"
              ? row.delivery_address.trim()
              : "",
          city:
            zone === "inside_sylhet" || zone === "outside_sylhet"
              ? getDeliveryZoneLabel(zone)
              : "Bangladesh",
          district: zone,
          totalOrders: 1,
          totalSpentBDT: spentAdd,
          lastOrderId: typeof row.id === "string" ? row.id : null,
          lastOrderAt: createdAt,
          createdAt,
          orders: ordersByNormPhone.get(norm) ?? [],
        });
      } else {
        existing.totalOrders += 1;
        existing.totalSpentBDT += spentAdd;
        if (createdAt && (!existing.createdAt || createdAt < existing.createdAt)) {
          existing.createdAt = createdAt;
        }
      }
    }
    allCustomers = Array.from(byPhone.values());
  } else {
    return { ok: false, error: "ADMIN_DB_UNAVAILABLE" };
  }

  // Summary KPIs across all customers
  const now = new Date();
  const monthStartIso = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1),
  ).toISOString();

  const summary = {
    totalCustomers: allCustomers.length,
    repeatBuyers: allCustomers.filter((c) => c.totalOrders > 1).length,
    newThisMonth: allCustomers.filter(
      (c) => (c.createdAt || c.lastOrderAt) >= monthStartIso,
    ).length,
  };

  // Search filter
  const filtered = queryText
    ? allCustomers.filter((c) => {
        const hay = `${c.fullName} ${c.phone} ${c.phoneNormalized} ${c.address} ${c.city}`.toLowerCase();
        return hay.includes(queryText);
      })
    : allCustomers;

  // Sort
  filtered.sort((a, b) => {
    if (sort === "most_orders") {
      return b.totalOrders - a.totalOrders || b.lastOrderAt.localeCompare(a.lastOrderAt);
    }
    if (sort === "highest_spend") {
      return b.totalSpentBDT - a.totalSpentBDT || b.lastOrderAt.localeCompare(a.lastOrderAt);
    }
    return b.lastOrderAt.localeCompare(a.lastOrderAt);
  });

  const totalFiltered = filtered.length;
  const totalPages = Math.max(1, Math.ceil(totalFiltered / pageSize));
  const page = Math.min(requestedPage, totalPages);
  const start = (page - 1) * pageSize;

  return {
    ok: true,
    usingOrdersFallback,
    summary,
    customers: filtered.slice(start, start + pageSize),
    totalFiltered,
    page,
    pageSize,
    totalPages,
  };
}
