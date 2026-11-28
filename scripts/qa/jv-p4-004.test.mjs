/**
 * JV-P4-004 — Sanitize database error messages
 *
 * Customers must only ever see generic, safe messages. Detailed PostgREST /
 * PostgreSQL diagnostics stay in server-side logs, redacted of credentials and
 * customer data.
 */
import assert from "node:assert/strict";
import {
  assertSafeUserPayload,
  captureServerErrors,
  createRunner,
  installFetchMock,
  withSupabaseEnv,
} from "./harness.mjs";

const {
  processOrderSubmission,
  validateCartOnServer,
  SAFE_ORDER_ERROR_MESSAGE,
  SAFE_CATALOGUE_ERROR_MESSAGE,
} = await import("@/lib/server/order-service");
process.env.LIVE_CHECKOUT_ENABLED = "true";
const { logSupabaseDiagnostic } = await import("@/lib/supabase/server");

const FAKE_KEY = "sb_secret_FAKEKEYVALUE0123456789";
const PHONE = "01712345678";
const ADDRESS = "House 12, Road 3, Zindabazar, Sylhet";
const PRODUCT_A = "11111111-1111-4111-8111-111111111111";
const VARIANT_A_M = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1";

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

function orderRow() {
  return {
    id: "33333333-3333-4333-8333-333333333333",
    order_number: "JV-261124-4821",
    idempotency_key: "jv-idem-p4-004-0001",
    customer_name: "Test Customer",
    order_phone: PHONE,
    delivery_zone: "inside_sylhet",
    delivery_address: ADDRESS,
    delivery_notes: null,
    payment_method: "COD",
    subtotal_bdt: 2400,
    delivery_charge_bdt: 70,
    total_bdt: 2470,
    status: "Order Placed",
    stock_deducted: false,
    created_at: "2026-11-24T10:00:00.000Z",
  };
}

function payload() {
  return {
    idempotencyKey: `jv-idem-p4-004-${Math.random().toString(36).slice(2, 10)}`,
    cartId: "test-cart",
    cartCreatedAt: Date.now(),
    cartExpiresAt: Date.now() + 60_000,
    customer: {
      customerName: "Test Customer",
      orderPhone: PHONE,
      deliveryZone: "inside_sylhet",
      deliveryAddress: ADDRESS,
      deliveryNotes: "",
    },
    paymentMethod: "COD",
    items: [{ productId: PRODUCT_A, slug: "live-jersey-a", size: "M", quantity: 2 }],
  };
}

function routesWithRpcFailure(failure) {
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
        method === "POST" &&
        url.includes("/rest/v1/rpc/create_guest_order_with_items"),
      respond: () => failure,
    },
  ];
}

function assertDiagnosticsAreSafe(lines) {
  const joined = lines.join("\n");
  assert.ok(!joined.includes(FAKE_KEY), "diagnostics must not contain the service role key");
  assert.ok(!joined.includes(PHONE), "diagnostics must not contain the customer phone");
  assert.ok(!joined.includes(ADDRESS), "diagnostics must not contain the delivery address");
}

const run = createRunner();
let restoreEnv = withSupabaseEnv(null);

console.log("\nJV-P4-004 — Sanitize database error messages\n");

const scenarios = [
  {
    name: "duplicate key constraint (23505)",
    failure: {
      status: 409,
      body: {
        code: "23505",
        message:
          'duplicate key value violates unique constraint "orders_idempotency_key_key"',
        details: "Key (idempotency_key)=(jv-idem) already exists.",
      },
    },
  },
  {
    name: "foreign key violation (23503)",
    failure: {
      status: 409,
      body: {
        code: "23503",
        message:
          'insert on table "order_items" violates foreign key constraint "order_items_product_id_fkey"',
      },
    },
  },
  {
    name: "invalid UUID syntax (22P02)",
    failure: {
      status: 400,
      body: {
        code: "22P02",
        message: 'invalid input syntax for type uuid: "featured-home-01"',
      },
    },
  },
  {
    name: "PostgREST upstream failure (500)",
    failure: {
      status: 500,
      body: {
        code: "XX000",
        message: "relation public.orders does not exist",
        hint: "check search_path",
      },
    },
  },
];

for (const scenario of scenarios) {
  await run.test(`${scenario.name} returns only a generic message`, async () => {
    restoreEnv = withSupabaseEnv({ url: "https://example.supabase.co", key: FAKE_KEY });
    const captured = captureServerErrors();
    installFetchMock(routesWithRpcFailure(scenario.failure));

    const result = await processOrderSubmission(payload());
    captured.restore();

    assert.equal(result.ok, false);
    if (result.ok) throw new Error("expected failure");
    assert.equal(result.error, SAFE_ORDER_ERROR_MESSAGE);
    assert.ok(/^[1-5]\d\d$/.test(String(result.status)), "status must stay meaningful");
    assertSafeUserPayload(result, [FAKE_KEY]);
    assertDiagnosticsAreSafe(captured.lines);
    assert.ok(captured.lines.length > 0, "server diagnostics must not be swallowed");
    restoreEnv();
  });
}

await run.test("database unavailable (network failure) returns generic 503", async () => {
  restoreEnv = withSupabaseEnv({ url: "https://example.supabase.co", key: FAKE_KEY });
  const captured = captureServerErrors();
  globalThis.fetch = async () => {
    throw new TypeError("fetch failed");
  };

  const result = await processOrderSubmission(payload());
  captured.restore();

  assert.equal(result.ok, false);
  if (result.ok) throw new Error("expected failure");
  assert.equal(result.status, 503);
  assert.equal(result.error, SAFE_ORDER_ERROR_MESSAGE);
  assertSafeUserPayload(result, [FAKE_KEY]);
  assertDiagnosticsAreSafe(captured.lines);
  assert.ok(captured.lines.some((line) => line.includes("fetch failed")));
  restoreEnv();
});

await run.test("cart validation read failures never leak table/column names", async () => {
  restoreEnv = withSupabaseEnv({ url: "https://example.supabase.co", key: FAKE_KEY });
  const captured = captureServerErrors();
  installFetchMock([
    {
      match: () => true,
      respond: () => ({
        status: 400,
        body: {
          code: "42703",
          message: 'column products.price_bdt does not exist',
          hint: "Perhaps you meant to reference the column products.price",
        },
      }),
    },
  ]);

  const result = await validateCartOnServer({
    items: [{ productId: PRODUCT_A, size: "M", quantity: 1 }],
  });
  captured.restore();

  assert.equal(result.valid, false);
  assert.deepEqual(result.warnings, [SAFE_CATALOGUE_ERROR_MESSAGE]);
  assertSafeUserPayload(result);
  assertDiagnosticsAreSafe(captured.lines);
  assert.ok(captured.lines.some((line) => line.includes("42703")));
  restoreEnv();
});

await run.test("diagnostic logger redacts phones, keys and bearer tokens", async () => {
  const captured = captureServerErrors();
  logSupabaseDiagnostic("redaction-test", {
    status: 400,
    postgrestCode: "22P02",
    message: `failed for order_phone=${PHONE} key=${FAKE_KEY} Authorization: Bearer abc123def456`,
  });
  captured.restore();

  const line = captured.lines.join(" ");
  assert.ok(!line.includes(PHONE));
  assert.ok(!line.includes(FAKE_KEY));
  assert.ok(!line.includes("abc123def456"));
  assert.ok(line.includes("[redacted-phone]"));
  assert.ok(line.includes("[redacted-key]"));
  assert.ok(line.includes("22P02"), "the generic PostgREST code stays useful");
});

await run.test("client validation errors remain helpful without internal detail", async () => {
  restoreEnv = withSupabaseEnv(null);
  installFetchMock([]);
  const result = await processOrderSubmission({
    ...payload(),
    customer: {
      customerName: "A",
      orderPhone: "12345",
      deliveryZone: "inside_sylhet",
      deliveryAddress: "short",
      deliveryNotes: "",
    },
  });
  assert.equal(result.ok, false);
  if (result.ok) throw new Error("expected failure");
  assert.equal(result.status, 400);
  assert.ok(result.fieldErrors && Object.keys(result.fieldErrors).length > 0);
  assertSafeUserPayload(result, [FAKE_KEY]);
  restoreEnv();
});

run.summary("JV-P4-004");
