import "server-only";

import { normalizeCustomerPhone } from "@/lib/customers-service";
import {
  isSupabaseConfigured,
  supabaseRestRequest,
} from "@/lib/supabase/server";
import { isValidBangladeshPhone, normalizeBangladeshPhone } from "@/lib/validation";

export type IncompleteOrderStatus =
  | "open"
  | "contacted"
  | "recovered"
  | "dismissed";

export type IncompleteOrderCartItem = {
  productId?: string;
  name: string;
  size: string;
  quantity: number;
  unitPriceBDT?: number;
  customName?: string;
  customNumber?: string;
};

export type IncompleteOrderRecord = {
  id: string;
  sessionToken: string;
  fullName: string;
  phone: string;
  phoneNormalized: string;
  address: string;
  city: string;
  cartItems: IncompleteOrderCartItem[];
  subtotalBDT: number;
  status: IncompleteOrderStatus;
  convertedOrderId: string | null;
  adminNote: string;
  createdAt: string;
  updatedAt: string;
};

type RawIncompleteOrderRow = {
  id: string;
  session_token: string;
  full_name: string | null;
  phone: string;
  phone_normalized: string;
  address: string | null;
  city: string | null;
  cart_items: unknown;
  subtotal_bdt: number | null;
  status: string;
  converted_order_id: string | null;
  admin_note: string | null;
  created_at: string;
  updated_at: string;
};

const VALID_STATUSES = new Set<IncompleteOrderStatus>([
  "open",
  "contacted",
  "recovered",
  "dismissed",
]);

function mapRow(row: RawIncompleteOrderRow): IncompleteOrderRecord {
  const rawItems = Array.isArray(row.cart_items) ? row.cart_items : [];
  const cartItems: IncompleteOrderCartItem[] = rawItems
    .filter((x): x is Record<string, unknown> => Boolean(x && typeof x === "object"))
    .slice(0, 30)
    .map((item) => ({
      productId: typeof item.productId === "string" ? item.productId : undefined,
      name: typeof item.name === "string" ? item.name.slice(0, 120) : "Jersey Item",
      size: typeof item.size === "string" ? item.size.slice(0, 12) : "",
      quantity:
        typeof item.quantity === "number" && Number.isFinite(item.quantity)
          ? Math.max(1, Math.min(99, Math.round(item.quantity)))
          : 1,
      unitPriceBDT:
        typeof item.unitPriceBDT === "number" && Number.isFinite(item.unitPriceBDT)
          ? Math.max(0, Math.round(item.unitPriceBDT))
          : undefined,
      customName:
        typeof item.customName === "string" ? item.customName.slice(0, 24) : undefined,
      customNumber:
        typeof item.customNumber === "string" ? item.customNumber.slice(0, 6) : undefined,
    }));

  const status = VALID_STATUSES.has(row.status as IncompleteOrderStatus)
    ? (row.status as IncompleteOrderStatus)
    : "open";

  return {
    id: row.id,
    sessionToken: row.session_token,
    fullName: row.full_name?.trim() || "Guest Shopper",
    phone: row.phone,
    phoneNormalized: row.phone_normalized,
    address: row.address?.trim() || "",
    city: row.city?.trim() || "",
    cartItems,
    subtotalBDT:
      typeof row.subtotal_bdt === "number" && Number.isFinite(row.subtotal_bdt)
        ? Math.max(0, Math.round(row.subtotal_bdt))
        : 0,
    status,
    convertedOrderId: row.converted_order_id ?? null,
    adminNote: row.admin_note?.trim() || "",
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

/**
 * Silently upserts a checkout draft into `public.incomplete_orders`.
 * Never throws or blocks checkout if the table has not been migrated yet.
 */
export async function upsertIncompleteOrderDraft(input: {
  sessionToken: string;
  fullName?: string;
  phone: string;
  address?: string;
  city?: string;
  cartItems: IncompleteOrderCartItem[];
  subtotalBDT: number;
}): Promise<{ ok: boolean; tableMissing?: boolean }> {
  if (!isSupabaseConfigured()) return { ok: false };

  const cleanToken = input.sessionToken.trim().slice(0, 120);
  if (cleanToken.length < 8) return { ok: false };

  if (!isValidBangladeshPhone(input.phone)) return { ok: false };
  const localPhone = normalizeBangladeshPhone(input.phone);
  const phoneNormalized = normalizeCustomerPhone(localPhone);
  if (!phoneNormalized || input.cartItems.length === 0) return { ok: false };

  const nowIso = new Date().toISOString();
  const payload = {
    session_token: cleanToken,
    full_name: (input.fullName ?? "").trim().slice(0, 120) || null,
    phone: localPhone,
    phone_normalized: phoneNormalized,
    address: (input.address ?? "").trim().slice(0, 400) || null,
    city: (input.city ?? "").trim().slice(0, 80) || null,
    cart_items: input.cartItems.slice(0, 30),
    subtotal_bdt: Math.max(0, Math.round(input.subtotalBDT || 0)),
    updated_at: nowIso,
  };

  try {
    const res = await supabaseRestRequest<RawIncompleteOrderRow[]>(
      "incomplete_orders?on_conflict=session_token",
      {
        method: "POST",
        headers: {
          Prefer: "resolution=merge-duplicates,return=minimal",
        },
        body: JSON.stringify(payload),
        quietMissingTable: true,
      },
    );

    if (res.postgrestCode === "PGRST205" || res.status === 404) {
      return { ok: false, tableMissing: true };
    }
    return { ok: !res.error };
  } catch {
    return { ok: false };
  }
}

/**
 * Automatically marks open incomplete orders matching the checkout sessionToken
 * or customer phone (within last 24h) as `recovered` when a real order succeeds.
 */
export async function markIncompleteOrderRecovered(input: {
  sessionToken?: string | null;
  phone: string;
  convertedOrderId?: string | null;
}): Promise<void> {
  if (!isSupabaseConfigured()) return;

  const phoneNormalized = normalizeCustomerPhone(input.phone);
  const cleanToken = input.sessionToken?.trim().slice(0, 120) || "";
  if (!phoneNormalized && !cleanToken) return;

  const nowIso = new Date().toISOString();
  const cutoffIso = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();

  try {
    // Check via lightweight GET first so we only issue PATCH writes when an
    // actual open/contacted abandoned draft exists for this session or phone.
    const matchingIds = new Set<string>();

    if (cleanToken) {
      const tokenCheck = await supabaseRestRequest<{ id: string }[]>(
        `incomplete_orders?select=id&session_token=eq.${encodeURIComponent(cleanToken)}&status=in.(open,contacted)&limit=5`,
        { quietMissingTable: true },
      );
      if (Array.isArray(tokenCheck.data)) {
        for (const r of tokenCheck.data) {
          if (r.id) matchingIds.add(r.id);
        }
      }
    }

    if (phoneNormalized) {
      const phoneCheck = await supabaseRestRequest<{ id: string }[]>(
        `incomplete_orders?select=id&phone_normalized=eq.${encodeURIComponent(phoneNormalized)}&status=in.(open,contacted)&updated_at=gte.${encodeURIComponent(cutoffIso)}&limit=10`,
        { quietMissingTable: true },
      );
      if (Array.isArray(phoneCheck.data)) {
        for (const r of phoneCheck.data) {
          if (r.id) matchingIds.add(r.id);
        }
      }
    }

    if (matchingIds.size === 0) return;

    const idFilter = Array.from(matchingIds)
      .map((id) => `"${id}"`)
      .join(",");

    await supabaseRestRequest(
      `incomplete_orders?id=in.(${encodeURIComponent(idFilter)})`,
      {
        method: "PATCH",
        headers: { Prefer: "return=minimal" },
        body: JSON.stringify({
          status: "recovered",
          converted_order_id: input.convertedOrderId ?? null,
          updated_at: nowIso,
        }),
        quietMissingTable: true,
      },
    );
  } catch {
    // Non-blocking: never interfere with order creation
  }
}

export async function fetchIncompleteOrders(params?: {
  status?: IncompleteOrderStatus | "all";
  search?: string;
}): Promise<{
  ok: true;
  records: IncompleteOrderRecord[];
  counts: Record<IncompleteOrderStatus, number>;
  tableMissing: boolean;
} | {
  ok: false;
  error: "ADMIN_DB_NOT_CONFIGURED" | "ADMIN_DB_UNAVAILABLE";
}> {
  if (!isSupabaseConfigured()) {
    return { ok: false, error: "ADMIN_DB_NOT_CONFIGURED" };
  }

  const res = await supabaseRestRequest<RawIncompleteOrderRow[]>(
    "incomplete_orders?select=*&order=updated_at.desc&limit=300",
    { quietMissingTable: true },
  );

  if (res.postgrestCode === "PGRST205" || res.status === 404) {
    return {
      ok: true,
      records: [],
      counts: { open: 0, contacted: 0, recovered: 0, dismissed: 0 },
      tableMissing: true,
    };
  }

  if (res.error || !Array.isArray(res.data)) {
    return { ok: false, error: "ADMIN_DB_UNAVAILABLE" };
  }

  const allMapped = res.data.map(mapRow);
  const counts: Record<IncompleteOrderStatus, number> = {
    open: 0,
    contacted: 0,
    recovered: 0,
    dismissed: 0,
  };
  for (const r of allMapped) {
    counts[r.status] += 1;
  }

  let filtered = allMapped;
  if (params?.status && params.status !== "all" && VALID_STATUSES.has(params.status)) {
    filtered = filtered.filter((r) => r.status === params.status);
  }
  const q = params?.search?.trim().toLowerCase() ?? "";
  if (q) {
    filtered = filtered.filter(
      (r) =>
        r.fullName.toLowerCase().includes(q) ||
        r.phone.toLowerCase().includes(q) ||
        r.phoneNormalized.includes(q) ||
        r.address.toLowerCase().includes(q) ||
        r.city.toLowerCase().includes(q),
    );
  }

  return {
    ok: true,
    records: filtered,
    counts,
    tableMissing: false,
  };
}

export async function fetchOpenIncompleteOrdersCount(): Promise<number> {
  if (!isSupabaseConfigured()) return 0;
  try {
    const res = await supabaseRestRequest<{ id: string }[]>(
      "incomplete_orders?select=id&status=eq.open&limit=1",
      {
        headers: { Prefer: "count=exact" },
        quietMissingTable: true,
      },
    );
    if (res.error || typeof res.totalCount !== "number") return 0;
    return res.totalCount;
  } catch {
    return 0;
  }
}

export async function updateIncompleteOrderStatus(input: {
  id: string;
  status: IncompleteOrderStatus;
  adminNote?: string;
}): Promise<{ ok: true; record: IncompleteOrderRecord } | { ok: false; status: number; error: string }> {
  if (!isSupabaseConfigured()) {
    return { ok: false, status: 503, error: "Database is not configured." };
  }
  if (!VALID_STATUSES.has(input.status)) {
    return { ok: false, status: 400, error: "Invalid incomplete order status." };
  }

  const body: Record<string, unknown> = {
    status: input.status,
    updated_at: new Date().toISOString(),
  };
  if (typeof input.adminNote === "string") {
    body.admin_note = input.adminNote.trim().slice(0, 500) || null;
  }

  const res = await supabaseRestRequest<RawIncompleteOrderRow[]>(
    `incomplete_orders?id=eq.${encodeURIComponent(input.id)}&select=*`,
    {
      method: "PATCH",
      headers: { Prefer: "return=representation" },
      body: JSON.stringify(body),
      quietMissingTable: true,
    },
  );

  if (res.postgrestCode === "PGRST205" || res.status === 404) {
    return {
      ok: false,
      status: 503,
      error: "Incomplete orders table is not migrated yet.",
    };
  }
  if (res.error || !Array.isArray(res.data) || res.data.length === 0) {
    return {
      ok: false,
      status: 404,
      error: "Incomplete order record not found.",
    };
  }

  return { ok: true, record: mapRow(res.data[0]) };
}
