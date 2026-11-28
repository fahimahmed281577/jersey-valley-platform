/**
 * JV-P4-002 — Atomic order + order_items creation
 *
 * Live checkout must persist the parent order and every order item inside a
 * single PostgreSQL transaction (`create_guest_order_with_items` RPC). There is
 * no two-request fallback, because that could leave an orphaned parent order.
 */
import assert from "node:assert/strict";
import {
  assertSafeUserPayload,
  captureServerErrors,
  createRunner,
  installFetchMock,
  withSupabaseEnv,
} from "./harness.mjs";

const { processOrderSubmission, SAFE_ORDER_ERROR_MESSAGE } = await import(
  "@/lib/server/order-service"
);
process.env.LIVE_CHECKOUT_ENABLED = "true";

const FAKE_KEY = "test-service-role-key-not-a-real-secret";
const PRODUCT_A = "11111111-1111-4111-8111-111111111111";
const VARIANT_A_M = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1";
const ORDER_ID = "33333333-3333-4333-8333-333333333333";
const ORDER_NUMBER = "JV-261124-4821";
const IDEM = "jv-idem-audit-0001";

const productRow = {
  id: PRODUCT_A,
  slug: "live-jersey-a",
  name: "Live Jersey A",
  club: "Live Club",
  season: "2025/26",
  price_bdt: 1200,
  is_active: true,
};

const variantRow = {
  id: VARIANT_A_M,
  product_id: PRODUCT_A,
  size: "M",
  stock_quantity: 5,
  is_available: true,
};

function orderRow(overrides = {}) {
  return {
    id: ORDER_ID,
    order_number: ORDER_NUMBER,
    idempotency_key: IDEM,
    customer_name: "Test Customer",
    order_phone: "01712345678",
    delivery_zone: "inside_sylhet",
    delivery_address: "House 12, Road 3, Zindabazar, Sylhet",
    delivery_notes: null,
    payment_method: "COD",
    subtotal_bdt: 2400,
    delivery_charge_bdt: 70,
    total_bdt: 2470,
    status: "Order Placed",
    stock_deducted: false,
    created_at: "2026-11-24T10:00:00.000Z",
    ...overrides,
  };
}

function itemRow(overrides = {}) {
  return {
    product_id: PRODUCT_A,
    product_name_snapshot: "Live Jersey A",
    club_snapshot: "Live Club",
    season_snapshot: "2025/26",
    size: "M",
    quantity: 2,
    unit_price_bdt: 1200,
    line_total_bdt: 2400,
    custom_name: "",
    custom_number: "",
    ...overrides,
  };
}

function payload(overrides = {}) {
  return {
    idempotencyKey: IDEM,
    cartId: "test-cart",
    cartCreatedAt: Date.now(),
    cartExpiresAt: Date.now() + 60_000,
    customer: {
      customerName: "Test Customer",
      orderPhone: "01712345678",
      deliveryZone: "inside_sylhet",
      deliveryAddress: "House 12, Road 3, Zindabarar, Sylhet",
      deliveryNotes: "",
    },
    paymentMethod: "COD",
    items: [{ productId: PRODUCT_A, slug: "live-jersey-a", size: "M", quantity: 2 }],
    ...overrides,
  };
}

function catalogueRoutes() {
  return [
    {
      match: (url, method) => method === "GET" && url.includes("/rest/v1/orders?"),
      respond: () => ({ status: 200, body: [] }),
    },
    {
      match: (url, method) => method === "GET" && url.includes("/rest/v1/products?"),
      respond: () => ({ status: 200, body: [productRow] }),
    },
    {
      match: (url, method) =>
        method === "GET" && url.includes("/rest/v1/product_variants?"),
      respond: () => ({ status: 200, body: [variantRow] }),
    },
    {
      match: (url, method) =>
        method === "GET" && url.includes("/rest/v1/order_items?"),
      respond: () => ({ status: 200, body: [itemRow()] }),
    },
  ];
}

const rpcRoute = (result) => ({
  match: (url, method) =>
    method === "POST" && url.includes("/rest/v1/rpc/create_guest_order_with_items"),
  respond: () => result,
});

function rpcCalls(calls) {
  return calls.filter((c) => c.url.includes("/rpc/create_guest_order_with_items"));
}

function assertNoUnsafeWrites(calls) {
  for (const call of calls) {
    if (["PATCH", "PUT", "DELETE"].includes(call.method)) {
      throw new Error(`unexpected ${call.method} ${call.url}`);
    }
    if (
      call.method === "POST" &&
      (call.url.includes("/rest/v1/orders") ||
        call.url.includes("/rest/v1/order_items") ||
        call.url.includes("/rest/v1/product_variants"))
    ) {
      throw new Error(`unsafe direct table write: ${call.url}`);
    }
  }
}

const run = createRunner();
let restoreEnv = withSupabaseEnv(null);

console.log("\nJV-P4-002 — Atomic order + order items creation\n");

await run.test("successful checkout uses exactly one atomic RPC call", async () => {
  restoreEnv = withSupabaseEnv({ url: "https://example.supabase.co", key: FAKE_KEY });
  const calls = installFetchMock([
    ...catalogueRoutes(),
    rpcRoute({ status: 200, body: { status: "created", order: orderRow() } }),
  ]);

  const result = await processOrderSubmission(payload());

  assert.equal(result.ok, true);
  if (!result.ok) throw new Error(result.error);
  assert.equal(result.status, 201);
  assert.equal(result.receipt.orderNumber, ORDER_NUMBER);
  assert.equal(result.receipt.mode, "live_supabase");
  assert.equal(result.receipt.isDemonstrationPreview, false);
  assert.equal(result.receipt.status, "Order Placed");
  assert.equal(result.receipt.stockDeducted, false);
  assert.equal(result.receipt.totals.subtotalBDT, 2400);
  assert.equal(result.receipt.totals.deliveryChargeBDT, 70);
  assert.equal(result.receipt.totals.totalBDT, 2470);
  assert.equal(result.receipt.items.length, 1);

  assert.equal(rpcCalls(calls).length, 1, "exactly one atomic RPC insert");
  assertNoUnsafeWrites(calls);
  restoreEnv();
});

await run.test("RPC payload keeps COD, correct delivery charge and status policy", async () => {
  restoreEnv = withSupabaseEnv({ url: "https://example.supabase.co", key: FAKE_KEY });
  const calls = installFetchMock([
    ...catalogueRoutes(),
    rpcRoute({ status: 200, body: { status: "created", order: orderRow() } }),
  ]);

  await processOrderSubmission(payload());
  const body = rpcCalls(calls)[0].body;

  assert.equal(body.p_payment_method, "COD");
  assert.equal(body.p_delivery_zone, "inside_sylhet");
  assert.equal(body.p_delivery_charge_bdt, 70);
  assert.equal(body.p_subtotal_bdt, 2400);
  assert.equal(body.p_total_bdt, 2470);
  assert.equal(body.p_items.length, 1);
  assert.equal(body.p_items[0].variant_id, VARIANT_A_M);
  assert.equal(body.p_items[0].line_total_bdt, 2400);
  // Status / stock policy must never be supplied by the browser.
  assert.equal("status" in body, false);
  assert.equal("stock_deducted" in body, false);
  assert.equal("stock_quantity" in body.p_items[0], false);
  restoreEnv();
});

await run.test("outside Sylhet order transmits ৳120 delivery charge", async () => {
  restoreEnv = withSupabaseEnv({ url: "https://example.supabase.co", key: FAKE_KEY });
  const calls = installFetchMock([
    ...catalogueRoutes(),
    rpcRoute({
      status: 200,
      body: {
        status: "created",
        order: orderRow({ delivery_zone: "outside_sylhet", delivery_charge_bdt: 120, total_bdt: 2520 }),
      },
    }),
  ]);

  const overrides = payload();
  overrides.customer.deliveryZone = "outside_sylhet";
  const result = await processOrderSubmission(overrides);

  assert.equal(result.ok, true);
  const body = rpcCalls(calls)[0].body;
  assert.equal(body.p_delivery_charge_bdt, 120);
  assert.equal(body.p_total_bdt, 2520);
  restoreEnv();
});

await run.test("order insert failure rolls back and never falls back to two-step writes", async () => {
  restoreEnv = withSupabaseEnv({ url: "https://example.supabase.co", key: FAKE_KEY });
  const captured = captureServerErrors();
  const calls = installFetchMock([
    ...catalogueRoutes(),
    rpcRoute({
      status: 500,
      body: { code: "XX000", message: "insert failed for public.orders" },
    }),
  ]);

  const result = await processOrderSubmission(payload());
  captured.restore();

  assert.equal(result.ok, false);
  if (result.ok) throw new Error("expected failure");
  assert.equal(result.status, 503);
  assert.equal(result.error, SAFE_ORDER_ERROR_MESSAGE);
  assertSafeUserPayload(result);
  assert.equal(rpcCalls(calls).length, 1);
  assertNoUnsafeWrites(calls);
  assert.ok(captured.lines.length > 0, "internal diagnostics must still be logged");
  restoreEnv();
});

await run.test("order item insert failure (FK violation) leaves no order behind", async () => {
  restoreEnv = withSupabaseEnv({ url: "https://example.supabase.co", key: FAKE_KEY });
  const captured = captureServerErrors();
  const calls = installFetchMock([
    ...catalogueRoutes(),
    rpcRoute({
      status: 409,
      body: {
        code: "23503",
        message:
          'insert or update on table "order_items" violates foreign key constraint "order_items_variant_id_fkey"',
      },
    }),
  ]);

  const result = await processOrderSubmission(payload());
  captured.restore();

  assert.equal(result.ok, false);
  if (result.ok) throw new Error("expected failure");
  assert.equal(result.status, 503);
  assert.equal(result.error, SAFE_ORDER_ERROR_MESSAGE);
  assertSafeUserPayload(result);
  assertNoUnsafeWrites(calls);
  restoreEnv();
});

await run.test("missing atomic RPC fails safely instead of using the old two-step insert", async () => {
  restoreEnv = withSupabaseEnv({ url: "https://example.supabase.co", key: FAKE_KEY });
  const captured = captureServerErrors();
  const calls = installFetchMock([
    ...catalogueRoutes(),
    rpcRoute({
      status: 404,
      body: {
        code: "PGRST202",
        message:
          "Could not find the function public.create_guest_order_with_items in the schema cache",
      },
    }),
  ]);

  const result = await processOrderSubmission(payload());
  captured.restore();

  assert.equal(result.ok, false);
  if (result.ok) throw new Error("expected failure");
  assert.equal(result.status, 503);
  assert.equal(result.error, SAFE_ORDER_ERROR_MESSAGE);
  assertNoUnsafeWrites(calls);
  assert.ok(
    captured.lines.some((line) => line.includes("create_guest_order_with_items")),
    "operator log should explain the missing RPC",
  );
  restoreEnv();
});

await run.test("duplicate idempotency key replays the stored order without inserting", async () => {
  restoreEnv = withSupabaseEnv({ url: "https://example.supabase.co", key: FAKE_KEY });
  const calls = installFetchMock([
    {
      match: (url, method) => method === "GET" && url.includes("/rest/v1/orders?"),
      respond: () => ({ status: 200, body: [orderRow()] }),
    },
    {
      match: (url, method) =>
        method === "GET" && url.includes("/rest/v1/order_items?"),
      respond: () => ({ status: 200, body: [itemRow()] }),
    },
    rpcRoute({ status: 200, body: { status: "created", order: orderRow() } }),
  ]);

  const result = await processOrderSubmission(payload());

  assert.equal(result.ok, true);
  if (!result.ok) throw new Error(result.error);
  assert.equal(result.status, 200);
  assert.equal(result.receipt.orderNumber, ORDER_NUMBER);
  assert.equal(result.receipt.status, "Order Placed");
  assert.equal(result.receipt.totals.totalBDT, 2470);
  assert.equal(rpcCalls(calls).length, 0, "replay must not insert anything");
  assertNoUnsafeWrites(calls);
  restoreEnv();
});

await run.test("concurrent duplicate handled by the RPC replay path", async () => {
  restoreEnv = withSupabaseEnv({ url: "https://example.supabase.co", key: FAKE_KEY });
  const calls = installFetchMock([
    ...catalogueRoutes(),
    rpcRoute({ status: 200, body: { status: "replayed", order: orderRow() } }),
  ]);

  const result = await processOrderSubmission(payload());

  assert.equal(result.ok, true);
  if (!result.ok) throw new Error(result.error);
  assert.equal(result.status, 200);
  assert.equal(result.receipt.orderNumber, ORDER_NUMBER);
  assert.equal(result.receipt.items.length, 1);
  assert.equal(rpcCalls(calls).length, 1);
  assertNoUnsafeWrites(calls);
  restoreEnv();
});

await run.test("insufficient stock is rejected before any insert", async () => {
  restoreEnv = withSupabaseEnv({ url: "https://example.supabase.co", key: FAKE_KEY });
  const calls = installFetchMock([
    {
      match: (url, method) =>
        method === "GET" && url.includes("/rest/v1/product_variants?"),
      respond: () => ({ status: 200, body: [{ ...variantRow, stock_quantity: 1 }] }),
    },
    ...catalogueRoutes(),
    rpcRoute({ status: 200, body: { status: "created", order: orderRow() } }),
  ]);

  const result = await processOrderSubmission(payload());
  assert.equal(result.ok, false);
  if (result.ok) throw new Error("expected failure");
  assert.equal(result.status, 409);
  assert.equal(rpcCalls(calls).length, 0);
  assertNoUnsafeWrites(calls);
  restoreEnv();
});

await run.test("conceptual demo checkout performs no database writes at all", async () => {
  restoreEnv = withSupabaseEnv({ url: "https://example.supabase.co", key: FAKE_KEY });
  const calls = installFetchMock([]);
  const demoPayload = payload({
    idempotencyKey: "jv-idem-demo-atomic-1",
    items: [
      { productId: "featured-home-01", slug: "concept-home-jersey-01", size: "M", quantity: 1 },
    ],
  });

  const result = await processOrderSubmission(demoPayload);
  assert.equal(result.ok, true);
  if (!result.ok) throw new Error(result.error);
  assert.equal(result.receipt.mode, "conceptual_demo");
  assert.equal(result.receipt.isDemonstrationPreview, true);
  assert.equal(result.receipt.stockDeducted, false);
  assert.equal(result.receipt.totals.subtotalBDT, null);
  assert.equal(calls.length, 0, "demo mode must not touch Supabase");
  restoreEnv();
});

run.summary("JV-P4-002");
