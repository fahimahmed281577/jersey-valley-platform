/**
 * VERCEL HOBBY PREVIEW SAFETY — FAIL-CLOSED LIVE CHECKOUT KILL-SWITCH QA SUITE
 *
 * Proves that `LIVE_CHECKOUT_ENABLED`:
 *  1. Defaults to disabled (`false`) when unset, empty, or any value other than `"true"`.
 *  2. Rejects live UUID order creation via both `processOrderSubmission()` and
 *     `POST /api/orders` with HTTP 503 BEFORE any Supabase query or RPC call,
 *     even when `NEXT_PUBLIC_SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` are set.
 *  3. Preserves existing input validation (400 malformed/empty/bad-phone/mixed-cart,
 *     410 expired cart) when live checkout is disabled.
 *  4. Preserves safe in-memory Conceptual Demo preview checkout (`ALL_CONCEPT_PRODUCTS`)
 *     with zero Supabase network calls when live checkout is disabled.
 *  5. Allows live order creation ONLY when `LIVE_CHECKOUT_ENABLED="true"`, without
 *     altering stock deduction (`stockDeducted: false`) or Admin confirmation logic.
 */

import assert from "node:assert/strict";
import { ALL_CONCEPT_PRODUCTS } from "@/lib/concepts";
import {
  createRunner,
  installFetchMock,
  withSupabaseEnv,
} from "./harness.mjs";

const {
  KEY_LIVE_CHECKOUT_ENABLED,
  isLiveCheckoutEnabled,
  processOrderSubmission,
} = await import("@/lib/server/order-service");
const ordersRoute = await import("@/app/api/orders/route");

const run = createRunner();
const originalFetch = globalThis.fetch;

const LIVE_PRODUCT_ID = "11111111-1111-4111-8111-111111111111";
const LIVE_VARIANT_ID = "22222222-2222-4222-8222-222222222222";
const MOCK_SUPABASE_URL = "https://preview-safety.supabase.co";
const MOCK_SUPABASE_KEY = "sb_secret_preview_safety_test_key_000000";

async function withLiveCheckoutEnv(value, fn) {
  const prev = process.env[KEY_LIVE_CHECKOUT_ENABLED];
  if (value === undefined) delete process.env[KEY_LIVE_CHECKOUT_ENABLED];
  else process.env[KEY_LIVE_CHECKOUT_ENABLED] = value;
  try {
    return await fn();
  } finally {
    if (prev === undefined) delete process.env[KEY_LIVE_CHECKOUT_ENABLED];
    else process.env[KEY_LIVE_CHECKOUT_ENABLED] = prev;
  }
}

function buildLiveOrderPayload(overrides = {}) {
  return {
    idempotencyKey: `idem-kill-switch-${Math.random().toString(16).slice(2, 12)}`,
    cartId: "cart-kill-switch",
    cartCreatedAt: Date.now() - 1_000,
    cartExpiresAt: Date.now() + 60_000,
    paymentMethod: "COD",
    customer: {
      customerName: "Tanvir Ahmed",
      orderPhone: "01711223344",
      deliveryZone: "inside_sylhet",
      deliveryAddress: "House 12, Zindabazar, Sylhet 3100",
      deliveryNotes: "",
    },
    items: [
      {
        productId: LIVE_PRODUCT_ID,
        slug: "real-madrid-home",
        size: "M",
        quantity: 1,
      },
    ],
    ...overrides,
  };
}

function buildDemoOrderPayload(overrides = {}) {
  const concept = ALL_CONCEPT_PRODUCTS[0];
  return {
    idempotencyKey: `idem-demo-preview-${Math.random().toString(16).slice(2, 12)}`,
    cartId: "cart-demo-preview",
    cartCreatedAt: Date.now() - 1_000,
    cartExpiresAt: Date.now() + 60_000,
    paymentMethod: "COD",
    customer: {
      customerName: "Nusrat Jahan",
      orderPhone: "01811223344",
      deliveryZone: "inside_sylhet",
      deliveryAddress: "House 5, Amberkhana, Sylhet 3100",
      deliveryNotes: "",
    },
    items: [
      {
        productId: concept.id,
        slug: concept.slug,
        size: "L",
        quantity: 1,
      },
    ],
    ...overrides,
  };
}

function liveOrderRoutes() {
  return [
    {
      match: (url) => url.includes("/rest/v1/orders?idempotency_key=eq."),
      respond: () => ({ status: 200, body: [] }),
    },
    {
      match: (url) => url.includes("/rest/v1/products?"),
      respond: () => ({
        status: 200,
        body: [
          {
            id: LIVE_PRODUCT_ID,
            slug: "real-madrid-home",
            name: "Real Madrid Home Kit",
            club: "Real Madrid",
            season: "2025/26",
            price_bdt: 1350,
            is_active: true,
          },
        ],
      }),
    },
    {
      match: (url) => url.includes("/rest/v1/product_variants?"),
      respond: () => ({
        status: 200,
        body: [
          {
            id: LIVE_VARIANT_ID,
            product_id: LIVE_PRODUCT_ID,
            size: "M",
            stock_quantity: 10,
            is_available: true,
          },
        ],
      }),
    },
    {
      match: (url, method) =>
        method === "POST" && url.includes("/rest/v1/rpc/create_guest_order_with_items"),
      respond: () => ({
        status: 200,
        body: {
          status: "created",
          order: {
            id: "33333333-3333-4333-8333-333333333333",
            order_number: "JV-261128-9001",
            idempotency_key: "idem-enabled-0001",
            customer_name: "Tanvir Ahmed",
            order_phone: "01711223344",
            delivery_zone: "inside_sylhet",
            delivery_address: "House 12, Zindabazar, Sylhet 3100",
            delivery_notes: null,
            payment_method: "COD",
            subtotal_bdt: 1350,
            delivery_charge_bdt: 70,
            total_bdt: 1420,
            status: "Order Placed",
            stock_deducted: false,
            created_at: "2026-11-28T06:00:00.000Z",
          },
        },
      }),
    },
  ];
}

try {
  await run.test("1. isLiveCheckoutEnabled() defaults to false and accepts ONLY exact 'true'", async () => {
    for (const disabledVal of [undefined, "", "false", "0", "1", "TRUE", "yes", "on"]) {
      await withLiveCheckoutEnv(disabledVal, async () => {
        assert.equal(
          isLiveCheckoutEnabled(),
          false,
          `expected LIVE_CHECKOUT_ENABLED=${JSON.stringify(disabledVal)} to be disabled`,
        );
      });
    }
    await withLiveCheckoutEnv("true", async () => {
      assert.equal(isLiveCheckoutEnabled(), true);
    });
  });

  await run.test("2. Live order submission fails closed with HTTP 503 and ZERO Supabase calls when LIVE_CHECKOUT_ENABLED is unset or false", async () => {
    const restoreSupabase = withSupabaseEnv({
      url: MOCK_SUPABASE_URL,
      key: MOCK_SUPABASE_KEY,
    });
    try {
      for (const flagValue of [undefined, "false", "0"]) {
        await withLiveCheckoutEnv(flagValue, async () => {
          const calls = installFetchMock(liveOrderRoutes());

          // Direct service call
          const svcRes = await processOrderSubmission(buildLiveOrderPayload());
          assert.equal(svcRes.ok, false);
          if (svcRes.ok) throw new Error("expected 503 failure");
          assert.equal(svcRes.status, 503);
          assert.match(svcRes.error, /disabled/i);

          // HTTP POST /api/orders route call
          const httpRes = await ordersRoute.POST(
            new Request("https://preview.jerseyvalley.test/api/orders", {
              method: "POST",
              headers: { "content-type": "application/json" },
              body: JSON.stringify(buildLiveOrderPayload()),
            }),
          );
          assert.equal(httpRes.status, 503);
          const httpBody = await httpRes.json();
          assert.match(String(httpBody.error ?? ""), /disabled/i);

          // Strict zero-DB-mutation guarantee
          assert.equal(
            calls.length,
            0,
            `expected 0 Supabase/fetch calls when LIVE_CHECKOUT_ENABLED=${String(flagValue)}, saw ${calls.length}`,
          );
        });
      }
    } finally {
      restoreSupabase();
    }
  });

  await run.test("3. Existing input validation (400 & 410) is preserved before the kill-switch", async () => {
    const restoreSupabase = withSupabaseEnv({
      url: MOCK_SUPABASE_URL,
      key: MOCK_SUPABASE_KEY,
    });
    try {
      await withLiveCheckoutEnv(undefined, async () => {
        const calls = installFetchMock(liveOrderRoutes());

        // Invalid payment method -> 400
        const badPay = await processOrderSubmission(
          buildLiveOrderPayload({ paymentMethod: "CARD" }),
        );
        assert.equal(badPay.ok, false);
        assert.equal(badPay.status, 400);

        // Expired cart -> 410
        const expired = await processOrderSubmission(
          buildLiveOrderPayload({ cartExpiresAt: Date.now() - 10_000 }),
        );
        assert.equal(expired.ok, false);
        assert.equal(expired.status, 410);

        // Empty cart -> 400
        const empty = await processOrderSubmission(
          buildLiveOrderPayload({ items: [] }),
        );
        assert.equal(empty.ok, false);
        assert.equal(empty.status, 400);

        // Mixed conceptual + live cart -> 400
        const mixed = await processOrderSubmission(
          buildLiveOrderPayload({
            items: [
              { productId: LIVE_PRODUCT_ID, slug: "real-madrid-home", size: "M", quantity: 1 },
              {
                productId: ALL_CONCEPT_PRODUCTS[0].id,
                slug: ALL_CONCEPT_PRODUCTS[0].slug,
                size: "L",
                quantity: 1,
              },
            ],
          }),
        );
        assert.equal(mixed.ok, false);
        assert.equal(mixed.status, 400);

        assert.equal(calls.length, 0);
      });
    } finally {
      restoreSupabase();
    }
  });

  await run.test("4. Safe Conceptual Demo preview checkout remains functional with ZERO Supabase calls when LIVE_CHECKOUT_ENABLED is disabled", async () => {
    const restoreSupabase = withSupabaseEnv({
      url: MOCK_SUPABASE_URL,
      key: MOCK_SUPABASE_KEY,
    });
    try {
      await withLiveCheckoutEnv(undefined, async () => {
        const calls = installFetchMock(liveOrderRoutes());
        const demoRes = await processOrderSubmission(buildDemoOrderPayload());
        assert.equal(demoRes.ok, true);
        if (!demoRes.ok) throw new Error("expected conceptual demo preview to succeed");
        assert.equal(demoRes.status, 200);
        assert.equal(demoRes.receipt.isDemonstrationPreview, true);
        assert.equal(demoRes.receipt.stockDeducted, false);
        assert.match(demoRes.receipt.orderNumber, /^JV-DEMO-/);
        assert.equal(calls.length, 0, "conceptual demo must never call Supabase");
      });
    } finally {
      restoreSupabase();
    }
  });

  await run.test("5. Explicit LIVE_CHECKOUT_ENABLED='true' enables live order RPC with stockDeducted=false", async () => {
    const restoreSupabase = withSupabaseEnv({
      url: MOCK_SUPABASE_URL,
      key: MOCK_SUPABASE_KEY,
    });
    try {
      await withLiveCheckoutEnv("true", async () => {
        const calls = installFetchMock(liveOrderRoutes());
        const liveRes = await processOrderSubmission(
          buildLiveOrderPayload({ idempotencyKey: "idem-enabled-0001" }),
        );
        assert.equal(liveRes.ok, true);
        if (!liveRes.ok) throw new Error("expected live checkout to succeed when enabled");
        assert.equal(liveRes.status, 201);
        assert.equal(liveRes.receipt.isDemonstrationPreview, false);
        assert.equal(liveRes.receipt.status, "Order Placed");
        assert.equal(liveRes.receipt.stockDeducted, false);
        assert.ok(
          calls.some((c) => c.url.includes("/rest/v1/rpc/create_guest_order_with_items")),
          "expected create_guest_order_with_items RPC when explicitly enabled",
        );
      });
    } finally {
      restoreSupabase();
    }
  });
} finally {
  globalThis.fetch = originalFetch;
}

run.summary("Vercel Hobby Preview Safety — Fail-Closed Live Checkout Kill-Switch");
