/**
 * JV-P4-003 — Mixed conceptual / live product ID validation
 *
 * No conceptual placeholder ID and no malformed ID may ever reach a PostgREST
 * UUID filter, and mixed carts are rejected before any database access.
 */
import assert from "node:assert/strict";
import {
  assertNoMutation,
  assertSafeUserPayload,
  createRunner,
  installFetchMock,
  withSupabaseEnv,
} from "./harness.mjs";

const { validateCartOnServer, processOrderSubmission } = await import(
  "@/lib/server/order-service"
);
process.env.LIVE_CHECKOUT_ENABLED = "true";

const FAKE_KEY = "test-service-role-key-not-a-real-secret";
const PRODUCT_A = "11111111-1111-4111-8111-111111111111";
const VARIANT_A_M = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1";
const VARIANT_A_L = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2";

const productRow = {
  id: PRODUCT_A,
  slug: "live-jersey-a",
  name: "Live Jersey A",
  club: "Live Club",
  season: "2025/26",
  price_bdt: 1200,
  is_active: true,
};

const variants = [
  { id: VARIANT_A_M, product_id: PRODUCT_A, size: "M", stock_quantity: 5, is_available: true },
  { id: VARIANT_A_L, product_id: PRODUCT_A, size: "L", stock_quantity: 5, is_available: true },
];

function liveRoutes() {
  return [
    {
      match: (url, method) => method === "GET" && url.includes("/rest/v1/products?"),
      respond: () => ({ status: 200, body: [productRow] }),
    },
    {
      match: (url, method) =>
        method === "GET" && url.includes("/rest/v1/product_variants?"),
      respond: () => ({ status: 200, body: variants }),
    },
  ];
}

function orderPayload(items, overrides = {}) {
  return {
    idempotencyKey: `jv-idem-p4-003-${Math.random().toString(36).slice(2, 12)}`,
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

const run = createRunner();
let restoreEnv = withSupabaseEnv(null);

console.log("\nJV-P4-003 — Mixed conceptual / live product ID validation\n");

await run.test("all conceptual IDs resolve in conceptual mode only", async () => {
  restoreEnv = withSupabaseEnv({ url: "https://example.supabase.co", key: FAKE_KEY });
  const calls = installFetchMock(liveRoutes());
  const result = await validateCartOnServer({
    items: [
      { productId: "featured-home-01", size: "M", quantity: 1 },
      { productId: "new-night-01", size: "L", quantity: 1 },
    ],
  });
  assert.equal(result.valid, true);
  assert.equal(result.mode, "conceptual_demo");
  assert.equal(calls.length, 0);
  restoreEnv();
});

await run.test("all valid live UUIDs resolve in live mode", async () => {
  restoreEnv = withSupabaseEnv({ url: "https://example.supabase.co", key: FAKE_KEY });
  const calls = installFetchMock(liveRoutes());
  const result = await validateCartOnServer({
    items: [
      { productId: PRODUCT_A, size: "M", quantity: 1 },
      { productId: PRODUCT_A.toUpperCase(), size: "L", quantity: 1 },
    ],
  });
  assert.equal(result.valid, true);
  assert.equal(result.mode, "live_supabase");
  assert.equal(result.items.length, 2);
  assert.equal(result.subtotalBDT, 2400);
  assertNoMutation(calls);
  restoreEnv();
});

await run.test("mixed conceptual + live cart is rejected before any database query", async () => {
  restoreEnv = withSupabaseEnv({ url: "https://example.supabase.co", key: FAKE_KEY });
  const calls = installFetchMock(liveRoutes());
  const result = await validateCartOnServer({
    items: [
      { productId: "featured-home-01", size: "M", quantity: 1 },
      { productId: PRODUCT_A, size: "M", quantity: 1 },
    ],
  });
  assert.equal(result.valid, false);
  assert.equal(result.subtotalBDT, null);
  assert.equal(result.items.length, 0);
  assert.match(result.warnings.join(" "), /mixes conceptual/i);
  assert.equal(calls.length, 0, "no UUID query may run for a mixed cart");
  assertSafeUserPayload(result);
  restoreEnv();
});

await run.test("mixed cart is rejected by the order API without UUID queries", async () => {
  restoreEnv = withSupabaseEnv({ url: "https://example.supabase.co", key: FAKE_KEY });
  const calls = installFetchMock(liveRoutes());
  const result = await processOrderSubmission(
    orderPayload([
      { productId: "featured-home-01", slug: "concept-home-jersey-01", size: "M", quantity: 1 },
      { productId: PRODUCT_A, slug: "live-jersey-a", size: "M", quantity: 1 },
    ]),
  );
  assert.equal(result.ok, false);
  if (result.ok) throw new Error("expected failure");
  assert.equal(result.status, 400);
  assert.match(result.error, /mixes conceptual/i);
  assert.equal(calls.length, 0);
  assertSafeUserPayload(result);
  restoreEnv();
});

for (const badId of [
  "not-a-uuid",
  "11111111-1111-1111",
  "featured-home-99",
  "550e8400-e29b-41d4-a716-44665544", // one short
]) {
  await run.test(`malformed product id "${badId}" is rejected without a UUID query`, async () => {
    restoreEnv = withSupabaseEnv({ url: "https://example.supabase.co", key: FAKE_KEY });
    const calls = installFetchMock(liveRoutes());

    const validation = await validateCartOnServer({
      items: [{ productId: badId, size: "M", quantity: 1 }],
    });
    assert.equal(validation.valid, false);
    assert.equal(validation.items.length, 0);
    assert.ok(validation.warnings.length > 0);

    const order = await processOrderSubmission(
      orderPayload([{ productId: badId, slug: badId, size: "M", quantity: 1 }]),
    );
    assert.equal(order.ok, false);
    if (order.ok) throw new Error("expected failure");
    assert.equal(order.status, 400);
    assert.equal(calls.length, 0, "malformed ids must never reach PostgREST");
    assertSafeUserPayload(validation);
    assertSafeUserPayload(order);
    restoreEnv();
  });
}

await run.test("empty product id is ignored and cannot be ordered", async () => {
  restoreEnv = withSupabaseEnv({ url: "https://example.supabase.co", key: FAKE_KEY });
  const calls = installFetchMock(liveRoutes());

  const validation = await validateCartOnServer({
    items: [{ productId: "", size: "M", quantity: 1 }],
  });
  assert.equal(validation.valid, false);
  assert.equal(validation.items.length, 0);
  assert.equal(calls.length, 0);

  const order = await processOrderSubmission(
    orderPayload([{ productId: "", slug: "", size: "M", quantity: 1 }]),
  );
  assert.equal(order.ok, false);
  if (order.ok) throw new Error("expected failure");
  assert.equal(order.status, 400);
  assert.equal(calls.length, 0);
  restoreEnv();
});

await run.test("duplicate product ids with different sizes stay separate lines and dedupe the query", async () => {
  restoreEnv = withSupabaseEnv({ url: "https://example.supabase.co", key: FAKE_KEY });
  const calls = installFetchMock(liveRoutes());
  const result = await validateCartOnServer({
    items: [
      { productId: PRODUCT_A, size: "M", quantity: 1 },
      { productId: PRODUCT_A, size: "L", quantity: 2 },
    ],
  });

  assert.equal(result.valid, true);
  assert.equal(result.items.length, 2);
  assert.notEqual(result.items[0].lineKey, result.items[1].lineKey);
  assert.equal(result.subtotalBDT, 3600);

  const productQuery = calls.find((c) => c.url.includes("/rest/v1/products?"));
  const occurrences =
    productQuery.url.split(PRODUCT_A).length - 1;
  assert.equal(occurrences, 1, "product id must be queried once, not per line");
  restoreEnv();
});

await run.test("live ids with no Supabase credentials never touch the network", async () => {
  restoreEnv = withSupabaseEnv(null);
  const calls = installFetchMock(liveRoutes());
  const result = await processOrderSubmission(
    orderPayload([{ productId: PRODUCT_A, slug: "live-jersey-a", size: "M", quantity: 1 }]),
  );
  assert.equal(result.ok, false);
  if (result.ok) throw new Error("expected failure");
  assert.equal(result.status, 503);
  assert.equal(calls.length, 0);
  restoreEnv();
});

run.summary("JV-P4-003");
