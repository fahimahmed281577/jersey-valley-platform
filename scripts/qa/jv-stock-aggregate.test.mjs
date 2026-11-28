/**
 * JV-STOCK-AGGREGATE — Application-side variant-wide stock validation
 *
 * The database (supabase/schema.sql §8 step 2c) aggregates the requested
 * quantity of every cart line strictly by variant_id, so the Next.js
 * pre-validation must apply the same rule. Otherwise a legitimate multi-line
 * cart (plain jersey + custom-printed jerseys of the same size) passes
 * pre-validation and is then rejected inside the order RPC with a generic 503.
 *
 * No network, no database: all Supabase HTTP calls are mocked.
 */
import assert from "node:assert/strict";
import {
  assertNoMutation,
  assertSafeUserPayload,
  captureServerErrors,
  createRunner,
  installFetchMock,
  withSupabaseEnv,
} from "./harness.mjs";

const { validateCartOnServer, processOrderSubmission } = await import(
  "@/lib/server/order-service"
);
process.env.LIVE_CHECKOUT_ENABLED = "true";

const FAKE_KEY = "test-service-role-key-not-a-real-secret";
const SUPABASE_URL = "https://mock-project.supabase.co";

const PRODUCT_A = "11111111-1111-4111-8111-111111111111";
const PRODUCT_B = "22222222-2222-4222-8222-222222222222";
const VARIANT_A_L = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2";
const VARIANT_B_M = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1";
const ORDER_ID = "33333333-3333-4333-8333-333333333333";
const ORDER_NUMBER = "JV-261124-9001";
const IDEM = "jv-stock-agg-0001";

const productA = {
  id: PRODUCT_A,
  slug: "live-jersey-a",
  name: "Live Jersey A",
  club: "Live Club",
  season: "2025/26",
  price_bdt: 1200,
  is_active: true,
};
const productB = {
  id: PRODUCT_B,
  slug: "live-jersey-b",
  name: "Live Jersey B",
  club: "Other Club",
  season: "2024/25",
  price_bdt: 900,
  is_active: true,
};

function variantA(stock) {
  return {
    id: VARIANT_A_L,
    product_id: PRODUCT_A,
    size: "L",
    stock_quantity: stock,
    is_available: true,
  };
}
function variantB(stock) {
  return {
    id: VARIANT_B_M,
    product_id: PRODUCT_B,
    size: "M",
    stock_quantity: stock,
    is_available: true,
  };
}

/** Cart lines: plain 4 + printed 3 + printed 2 of the SAME variant (total 9). */
function sameVariantLines() {
  return [
    { productId: PRODUCT_A, size: "L", quantity: 4 },
    {
      productId: PRODUCT_A,
      size: "L",
      quantity: 3,
      customPrint: { name: "RONALDO", number: "7" },
    },
    {
      productId: PRODUCT_A,
      size: "L",
      quantity: 2,
      customPrint: { name: "MESSI", number: "10" },
    },
  ];
}

function catalogueRoutes({ aStock = 9, bStock = 20 } = {}) {
  return [
    {
      match: (url, method) =>
        method === "GET" && url.includes("/rest/v1/products?"),
      respond: () => ({ status: 200, body: [productA, productB] }),
    },
    {
      match: (url, method) =>
        method === "GET" && url.includes("/rest/v1/product_variants?"),
      respond: () => ({
        status: 200,
        body: [variantA(aStock), variantB(bStock)],
      }),
    },
  ];
}

function orderRoutes(options = {}) {
  const { rpcStatus = 200, rpcBody } = options;
  return [
    ...catalogueRoutes(options),
    {
      match: (url, method) =>
        method === "GET" && url.includes("/rest/v1/orders?"),
      respond: () => ({ status: 200, body: [] }),
    },
    {
      match: (url, method) =>
        method === "GET" && url.includes("/rest/v1/order_items?"),
      respond: () => ({ status: 200, body: [] }),
    },
    {
      match: (url, method) =>
        method === "POST" && url.includes("/rpc/create_guest_order_with_items"),
      respond: () => ({
        status: rpcStatus,
        body:
          rpcBody ??
          {
            status: "created",
            order: {
              id: ORDER_ID,
              order_number: ORDER_NUMBER,
              idempotency_key: IDEM,
              customer_name: "Test Customer",
              order_phone: "01712345678",
              delivery_zone: "inside_sylhet",
              delivery_address: "House 12, Road 3, Zindabazar, Sylhet",
              delivery_notes: null,
              payment_method: "COD",
              subtotal_bdt: 1200 * 9,
              delivery_charge_bdt: 70,
              total_bdt: 1200 * 9 + 70,
              status: "Order Placed",
              stock_deducted: false,
              created_at: "2026-11-24T10:00:00.000Z",
            },
          },
      }),
    },
  ];
}

function orderPayload(items, overrides = {}) {
  return {
    idempotencyKey: IDEM,
    cartId: "test-cart",
    cartCreatedAt: Date.now(),
    cartExpiresAt: Date.now() + 60_000,
    customer: {
      customerName: "Test Customer",
      orderPhone: "01712345678",
      deliveryZone: "inside_sylhet",
      deliveryAddress: "House 12, Road 3, Zindabazar, Sylhet",
      deliveryNotes: "",
    },
    paymentMethod: "COD",
    items,
    ...overrides,
  };
}

const runner = createRunner();
const restoreEnv = withSupabaseEnv({ url: SUPABASE_URL, key: FAKE_KEY });
const errors = captureServerErrors();

// ---------------------------------------------------------------------------
// 1. Aggregate within stock -> accepted
// ---------------------------------------------------------------------------
await runner.test("plain 4 + printed 3 + printed 2 of one variant, stock 9 -> valid", async () => {
  const calls = installFetchMock(catalogueRoutes({ aStock: 9 }));
  const result = await validateCartOnServer({
    deliveryZone: "inside_sylhet",
    items: sameVariantLines(),
  });

  assert.equal(result.valid, true);
  assert.equal(result.mode, "live_supabase");
  assert.equal(result.items.length, 3, "custom-print lines keep their identity");
  assert.equal(result.items.every((item) => item.available), true);
  assert.equal(result.warnings.length, 0);
  assert.equal(result.subtotalBDT, 1200 * 9);
  assert.equal(result.totalBDT, 1200 * 9 + 70);
  // Distinct line keys, identical variant-derived price.
  assert.equal(new Set(result.items.map((item) => item.lineKey)).size, 3);
  assertNoMutation(calls);
});

// ---------------------------------------------------------------------------
// 2. Aggregate above stock -> clear, safe rejection
// ---------------------------------------------------------------------------
await runner.test("plain 4 + printed 3 + printed 2 of one variant, stock 8 -> rejected", async () => {
  const calls = installFetchMock(catalogueRoutes({ aStock: 8 }));
  const result = await validateCartOnServer({
    deliveryZone: "inside_sylhet",
    items: sameVariantLines(),
  });

  assert.equal(result.valid, false, "aggregate 9 must not fit into stock 8");
  assert.equal(result.items.length, 3);
  assert.equal(
    result.items.every((item) => item.available === false),
    true,
    "every line of the over-committed variant is unavailable",
  );
  assert.equal(result.subtotalBDT, null);
  assert.equal(result.totalBDT, null);
  assert.equal(result.warnings.length, 1, "one warning per variant, not per line");
  assert.match(result.warnings[0], /requests 9 across all lines/);
  assert.match(result.warnings[0], /only 8 are available/);
  assert.ok(
    result.items.every((item) => /Only 8 left in size L/.test(item.message)),
    "per-line message states the real remaining quantity",
  );
  assertSafeUserPayload(result);
  assertNoMutation(calls);
});

// ---------------------------------------------------------------------------
// 3. Different variants validated independently
// ---------------------------------------------------------------------------
await runner.test("different variants validate independently (A 2/2, B 3/20) -> valid", async () => {
  installFetchMock(catalogueRoutes({ aStock: 2, bStock: 20 }));
  const result = await validateCartOnServer({
    deliveryZone: "outside_sylhet",
    items: [
      { productId: PRODUCT_A, size: "L", quantity: 2 },
      { productId: PRODUCT_B, size: "M", quantity: 3 },
    ],
  });

  assert.equal(result.valid, true);
  assert.equal(result.subtotalBDT, 1200 * 2 + 900 * 3);
  assert.equal(result.deliveryChargeBDT, 120);
});

await runner.test("one variant over stock rejects the whole cart (A 3/2, B 3/20)", async () => {
  installFetchMock(catalogueRoutes({ aStock: 2, bStock: 20 }));
  const result = await validateCartOnServer({
    deliveryZone: "inside_sylhet",
    items: [
      { productId: PRODUCT_A, size: "L", quantity: 3 },
      { productId: PRODUCT_B, size: "M", quantity: 3 },
    ],
  });

  assert.equal(result.valid, false);
  assert.equal(result.subtotalBDT, null);
  const byProduct = (id) => result.items.filter((item) => item.productId === id);
  assert.equal(byProduct(PRODUCT_A).every((item) => !item.available), true);
  assert.equal(byProduct(PRODUCT_B).every((item) => item.available), true);
});

// ---------------------------------------------------------------------------
// 4. Same variant, several custom names -> aggregated together
// ---------------------------------------------------------------------------
await runner.test("same variant with 3 custom names aggregates (10+10+5 vs stock 20) -> rejected", async () => {
  installFetchMock(catalogueRoutes({ aStock: 20 }));
  const result = await validateCartOnServer({
    deliveryZone: "inside_sylhet",
    items: [
      { productId: PRODUCT_A, size: "L", quantity: 10, customPrint: { name: "AAA", number: "1" } },
      { productId: PRODUCT_A, size: "L", quantity: 10, customPrint: { name: "BBB", number: "2" } },
      { productId: PRODUCT_A, size: "L", quantity: 5, customPrint: { name: "CCC", number: "3" } },
    ],
  });

  assert.equal(result.valid, false);
  assert.match(result.warnings[0], /requests 25 across all lines/);
});

await runner.test("same variant with 3 custom names aggregates (10+10 vs stock 20) -> valid", async () => {
  installFetchMock(catalogueRoutes({ aStock: 20 }));
  const result = await validateCartOnServer({
    deliveryZone: "inside_sylhet",
    items: [
      { productId: PRODUCT_A, size: "L", quantity: 10, customPrint: { name: "AAA", number: "1" } },
      { productId: PRODUCT_A, size: "L", quantity: 10, customPrint: { name: "BBB", number: "2" } },
    ],
  });

  assert.equal(result.valid, true);
  assert.equal(result.subtotalBDT, 1200 * 20);
});

// ---------------------------------------------------------------------------
// 5. Per-line maximum of 10 is preserved
// ---------------------------------------------------------------------------
await runner.test("individual cart line quantity above 10 is still rejected", async () => {
  installFetchMock(catalogueRoutes({ aStock: 99 }));
  const result = await validateCartOnServer({
    deliveryZone: "inside_sylhet",
    items: [{ productId: PRODUCT_A, size: "L", quantity: 11 }],
  });

  assert.equal(result.valid, false, "the cart cannot be checked out");
  assert.ok(
    result.warnings.some((warning) => /capped at 10/.test(warning)),
    "the existing per-line cap message is preserved",
  );
  // Existing behaviour (unchanged): the line is clamped to 10 so a subtotal is
  // still computed, but the cart stays invalid because a warning is present.
  assert.equal(result.items[0].quantity, 10);
  assert.equal(result.subtotalBDT, 1200 * 10);
});

// ---------------------------------------------------------------------------
// 6. Conceptual Demo Mode is untouched
// ---------------------------------------------------------------------------
await runner.test("conceptual demo mode still returns no price and no stock", async () => {
  const restoreNoSupabase = withSupabaseEnv(null);
  try {
    const calls = installFetchMock([]);
    const result = await validateCartOnServer({
      deliveryZone: "inside_sylhet",
      items: [{ productId: "featured-home-01", size: "L", quantity: 2 }],
    });

    assert.equal(result.mode, "conceptual_demo");
    assert.equal(result.valid, true);
    assert.equal(result.items[0].unitPriceBDT, null);
    assert.equal(result.items[0].lineSubtotalBDT, null);
    assert.equal(result.items[0].isConceptual, true);
    assert.equal(result.subtotalBDT, null);
    assert.equal(result.totalBDT, null);
    assert.equal(calls.length, 0, "demo mode never touches the database");
  } finally {
    restoreNoSupabase();
  }
});

await runner.test("mixed conceptual + live cart is still rejected", async () => {
  installFetchMock(catalogueRoutes({ aStock: 9 }));
  const result = await validateCartOnServer({
    deliveryZone: "inside_sylhet",
    items: [
      { productId: "featured-home-01", size: "L", quantity: 1 },
      { productId: PRODUCT_A, size: "L", quantity: 1 },
    ],
  });

  assert.equal(result.valid, false);
  assert.match(result.warnings[0], /mixes conceptual placeholder items/);
});

// ---------------------------------------------------------------------------
// 7. Checkout never deducts stock; RPC payload and identity unchanged
// ---------------------------------------------------------------------------
await runner.test("checkout sends one item per cart line and never deducts stock", async () => {
  const calls = installFetchMock(orderRoutes({ aStock: 9 }));
  const result = await processOrderSubmission(
    orderPayload([
      { productId: PRODUCT_A, size: "L", quantity: 4 },
      { productId: PRODUCT_A, size: "L", quantity: 3, customPrint: { name: "RONALDO", number: "7" } },
      { productId: PRODUCT_A, size: "L", quantity: 2, customPrint: { name: "MESSI", number: "10" } },
    ]),
  );

  assert.equal(result.ok, true);
  const rpc = calls.find((call) => call.url.includes("/rpc/create_guest_order_with_items"));
  assert.ok(rpc, "the atomic RPC is used");
  assert.equal(rpc.method, "POST");
  assert.equal(rpc.body.p_payment_method, "COD");
  assert.equal(rpc.body.p_items.length, 3, "cart-line identity preserved");
  assert.deepEqual(
    rpc.body.p_items.map((item) => item.quantity),
    [4, 3, 2],
  );
  assert.deepEqual(
    rpc.body.p_items.map((item) => item.custom_name),
    ["", "RONALDO", "MESSI"],
  );
  assert.equal(rpc.body.p_items.every((item) => item.variant_id === VARIANT_A_L), true);
  // Nothing may supply status / stock to the database.
  assert.equal("status" in rpc.body, false);
  assert.equal("stock_deducted" in rpc.body, false);
  assert.equal("p_stock_deducted" in rpc.body, false);
  // No PATCH/PUT/DELETE against any table => no stock deduction at checkout.
  const mutations = calls.filter(
    (call) =>
      /\/rest\/v1\/(?!rpc\/)/.test(call.url) &&
      ["PATCH", "PUT", "DELETE"].includes(call.method),
  );
  assert.deepEqual(mutations, [], "no table mutation during checkout");
});

await runner.test("checkout rejects an aggregate over-stock cart with a precise 409 (no RPC call)", async () => {
  const calls = installFetchMock(orderRoutes({ aStock: 8 }));
  const result = await processOrderSubmission(
    orderPayload([
      { productId: PRODUCT_A, size: "L", quantity: 4 },
      { productId: PRODUCT_A, size: "L", quantity: 3, customPrint: { name: "RONALDO", number: "7" } },
      { productId: PRODUCT_A, size: "L", quantity: 2, customPrint: { name: "MESSI", number: "10" } },
    ]),
  );

  assert.equal(result.ok, false);
  assert.equal(result.status, 409, "precise client error, not a generic 503");
  assert.match(result.error, /Only 8 left/);
  assert.match(result.error, /requests 9 across all lines/);
  assertSafeUserPayload(result);
  assert.equal(
    calls.some((call) => call.url.includes("/rpc/")),
    false,
    "the order RPC must not be reached",
  );
});

await runner.test("idempotent replay path is unchanged (same key returns the stored order)", async () => {
  const calls = installFetchMock([
    {
      match: (url, method) => method === "GET" && url.includes("/rest/v1/orders?"),
      respond: () => ({
        status: 200,
        body: [
          {
            id: ORDER_ID,
            order_number: ORDER_NUMBER,
            idempotency_key: IDEM,
            customer_name: "Test Customer",
            order_phone: "01712345678",
            delivery_zone: "inside_sylhet",
            delivery_address: "House 12, Road 3, Zindabazar, Sylhet",
            delivery_notes: null,
            payment_method: "COD",
            subtotal_bdt: 1200,
            delivery_charge_bdt: 70,
            total_bdt: 1270,
            status: "Order Placed",
            stock_deducted: false,
            created_at: "2026-11-24T10:00:00.000Z",
          },
        ],
      }),
    },
    {
      match: (url, method) => method === "GET" && url.includes("/rest/v1/order_items?"),
      respond: () => ({ status: 200, body: [] }),
    },
  ]);

  const result = await processOrderSubmission(
    orderPayload([{ productId: PRODUCT_A, size: "L", quantity: 1 }]),
  );

  assert.equal(result.ok, true);
  assert.equal(result.receipt.orderNumber, ORDER_NUMBER);
  assert.equal(
    calls.some((call) => call.url.includes("/rpc/")),
    false,
    "a replay never inserts again",
  );
});

// ---------------------------------------------------------------------------
// 8. No raw database text reaches the customer
// ---------------------------------------------------------------------------
await runner.test("no database internals leak into user-facing payloads", async () => {
  installFetchMock(catalogueRoutes({ aStock: 8 }));
  const rejected = await validateCartOnServer({
    deliveryZone: "inside_sylhet",
    items: sameVariantLines(),
  });
  assertSafeUserPayload(rejected);

  installFetchMock(orderRoutes({ aStock: 8 }));
  const rejectedOrder = await processOrderSubmission(
    orderPayload(sameVariantLines()),
  );
  assertSafeUserPayload(rejectedOrder);
});

errors.restore();
const summary = runner.summary("JV stock aggregation (application side)");
process.exit(summary.failed > 0 ? 1 : 0);
