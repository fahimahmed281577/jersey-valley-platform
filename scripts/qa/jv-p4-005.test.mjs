/**
 * JV-P4-005 — Order tracking rate limiting
 *
 * Exercises the real `/api/orders/track` Route Handler:
 *   • 10 requests / 60s per trusted client IP (trusted-proxy configuration only)
 *   • 5 failed phone attempts / 10 minutes per normalized Order ID
 *   • spoofed x-forwarded-for can never mint a new bucket
 *   • 429 + Retry-After on limit, with no internal detail
 *   • tracking still requires BOTH Order ID and matching order_phone
 */
import assert from "node:assert/strict";
import {
  assertSafeUserPayload,
  createRunner,
  installFetchMock,
} from "./harness.mjs";

const { POST } = await import("@/app/api/orders/track/route");
const {
  checkTrackOrderRateLimit,
  checkTrackOrderIdRateLimit,
  getTrackClientIdentity,
  recordTrackOrderFailure,
  TRACK_RATE_LIMIT_POLICY,
} = await import("@/lib/server/order-service");

const FAKE_KEY = "test-service-role-key-not-a-real-secret";
const ORDER_ROW = {
  id: "33333333-3333-4333-8333-333333333333",
  order_number: "JV-261124-7788",
  idempotency_key: "jv-idem-track-0001",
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
};
const ITEM_ROW = {
  product_id: "11111111-1111-4111-8111-111111111111",
  product_name_snapshot: "Live Jersey A",
  club_snapshot: "Live Club",
  season_snapshot: "2025/26",
  size: "M",
  quantity: 1,
  unit_price_bdt: 1200,
  line_total_bdt: 1200,
  custom_name: "",
  custom_number: "",
};

function trackRequest(body, headers = {}) {
  return new Request("https://jersey-valley.test/api/orders/track", {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: JSON.stringify(body),
  });
}

function withEnv(values) {
  const keys = ["VERCEL", "JV_TRUSTED_PROXY", "NEXT_PUBLIC_SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY"];
  const previous = {};
  for (const key of keys) previous[key] = process.env[key];
  for (const key of keys) delete process.env[key];
  Object.assign(process.env, values);
  return () => {
    for (const key of keys) {
      if (previous[key] === undefined) delete process.env[key];
      else process.env[key] = previous[key];
    }
  };
}

const run = createRunner();
let restoreEnv = withEnv({});

console.log("\nJV-P4-005 — Order tracking rate limiting\n");

await run.test("policy constants match the approved limits", () => {
  assert.equal(TRACK_RATE_LIMIT_POLICY.perClientIpMaxRequests, 10);
  assert.equal(TRACK_RATE_LIMIT_POLICY.perClientIpWindowMs, 60_000);
  assert.equal(TRACK_RATE_LIMIT_POLICY.perOrderIdMaxFailedAttempts, 5);
  assert.equal(TRACK_RATE_LIMIT_POLICY.perOrderIdWindowMs, 600_000);
});

await run.test("10 requests per 60s from the same trusted IP, then 429", async () => {
  restoreEnv = withEnv({ VERCEL: "1" });
  installFetchMock([]);
  const headers = { "x-vercel-forwarded-for": "203.0.113.10" };

  for (let attempt = 1; attempt <= 10; attempt += 1) {
    const response = await POST(
      trackRequest({ orderNumber: `JV-261124-90${String(attempt).padStart(2, "0")}`, orderPhone: "01712345678" }, headers),
    );
    assert.notEqual(response.status, 429, `attempt ${attempt} should be allowed`);
  }

  const blocked = await POST(
    trackRequest({ orderNumber: "JV-261124-9999", orderPhone: "01712345678" }, headers),
  );
  assert.equal(blocked.status, 429);
  assert.ok(Number(blocked.headers.get("retry-after")) > 0);
  const body = await blocked.json();
  assertSafeUserPayload(body);
  restoreEnv();
});

await run.test("different trusted IPs keep independent buckets", async () => {
  restoreEnv = withEnv({ VERCEL: "1" });
  installFetchMock([]);
  const firstIp = { "x-vercel-forwarded-for": "203.0.113.21" };
  const secondIp = { "x-vercel-forwarded-for": "203.0.113.22" };

  for (let attempt = 1; attempt <= 10; attempt += 1) {
    await POST(
      trackRequest({ orderNumber: `JV-261124-80${String(attempt).padStart(2, "0")}`, orderPhone: "01712345678" }, firstIp),
    );
  }
  const blockedFirst = await POST(
    trackRequest({ orderNumber: "JV-261124-8888", orderPhone: "01712345678" }, firstIp),
  );
  assert.equal(blockedFirst.status, 429);

  const allowedSecond = await POST(
    trackRequest({ orderNumber: "JV-261124-8889", orderPhone: "01712345678" }, secondIp),
  );
  assert.notEqual(allowedSecond.status, 429);
  restoreEnv();
});

await run.test("5 failed phone attempts for one Order ID, then 429", async () => {
  restoreEnv = withEnv({});
  installFetchMock([]);
  const orderNumber = "JV-261124-4401";

  for (let attempt = 1; attempt <= 5; attempt += 1) {
    const response = await POST(
      trackRequest({ orderNumber, orderPhone: `0171234567${attempt}` }),
    );
    assert.equal(response.status, 404, `attempt ${attempt} must be a normal miss`);
  }

  const blocked = await POST(
    trackRequest({ orderNumber, orderPhone: "01712345699" }),
  );
  assert.equal(blocked.status, 429);
  assert.ok(Number(blocked.headers.get("retry-after")) > 0);
  assertSafeUserPayload(await blocked.json());
  restoreEnv();
});

await run.test("a different Order ID is unaffected by another ID being blocked", async () => {
  restoreEnv = withEnv({});
  installFetchMock([]);
  const blockedId = "JV-261124-4402";
  for (let attempt = 1; attempt <= 5; attempt += 1) {
    await POST(trackRequest({ orderNumber: blockedId, orderPhone: "01712345678" }));
  }
  assert.equal(
    (await POST(trackRequest({ orderNumber: blockedId, orderPhone: "01712345678" }))).status,
    429,
  );

  const other = await POST(
    trackRequest({ orderNumber: "JV-261124-4403", orderPhone: "01712345678" }),
  );
  assert.equal(other.status, 404, "other Order IDs must still be checked");
  restoreEnv();
});

await run.test("spoofed x-forwarded-for is ignored without a trusted proxy", async () => {
  restoreEnv = withEnv({});
  const first = getTrackClientIdentity(
    new Request("https://jv.test/api/orders/track", {
      headers: { "x-forwarded-for": "1.1.1.1" },
    }),
  );
  const second = getTrackClientIdentity(
    new Request("https://jv.test/api/orders/track", {
      headers: { "x-forwarded-for": "9.9.9.9" },
    }),
  );

  assert.equal(first.trusted, false);
  assert.equal(second.trusted, false);
  assert.equal(first.key, second.key, "spoofed headers must not change identity");
  restoreEnv();
});

await run.test("configured proxy trusts only the final x-forwarded-for hop", async () => {
  restoreEnv = withEnv({ JV_TRUSTED_PROXY: "1" });
  const identity = getTrackClientIdentity(
    new Request("https://jv.test/api/orders/track", {
      headers: { "x-forwarded-for": "6.6.6.6, 198.51.100.7" },
    }),
  );
  assert.equal(identity.trusted, true);
  assert.equal(identity.source, "configured_proxy");
  assert.equal(identity.key, "proxy:198.51.100.7");

  const spoofedFirstHop = getTrackClientIdentity(
    new Request("https://jv.test/api/orders/track", {
      headers: { "x-forwarded-for": "7.7.7.7, 198.51.100.7" },
    }),
  );
  assert.equal(spoofedFirstHop.key, identity.key, "first hop must not influence identity");
  restoreEnv();
});

await run.test("IP limit window resets after 60 seconds", () => {
  const key = "qa-window-reset-ip";
  const now = 1_000_000;
  for (let attempt = 0; attempt < 10; attempt += 1) {
    assert.equal(checkTrackOrderRateLimit(key, now + attempt).allowed, true);
  }
  const blocked = checkTrackOrderRateLimit(key, now + 10);
  assert.equal(blocked.allowed, false);
  assert.ok(blocked.retryAfterSeconds > 0 && blocked.retryAfterSeconds <= 60);

  const afterWindow = checkTrackOrderRateLimit(key, now + 61_000);
  assert.equal(afterWindow.allowed, true, "window must reset after 60s");
});

await run.test("Order-ID failure window resets after 10 minutes", () => {
  const orderNumber = "JV-261124-5555";
  const now = 2_000_000;
  for (let attempt = 0; attempt < 5; attempt += 1) {
    assert.equal(checkTrackOrderIdRateLimit(orderNumber, now + attempt).allowed, true);
    recordTrackOrderFailure(orderNumber, now + attempt);
  }
  const blocked = checkTrackOrderIdRateLimit(orderNumber, now + 10);
  assert.equal(blocked.allowed, false);
  assert.ok(blocked.retryAfterSeconds > 500);

  const afterWindow = checkTrackOrderIdRateLimit(orderNumber, now + 600_001);
  assert.equal(afterWindow.allowed, true, "failure window must reset after 10 min");
});

await run.test("tracking still requires BOTH a matching Order ID and phone", async () => {
  restoreEnv = withEnv({
    NEXT_PUBLIC_SUPABASE_URL: "https://example.supabase.co",
    SUPABASE_SERVICE_ROLE_KEY: FAKE_KEY,
  });
  installFetchMock([
    {
      match: (url, method) => method === "GET" && url.includes("/rest/v1/orders?"),
      respond: ({ url }) => ({
        status: 200,
        // Only the exact phone match returns the order.
        body: url.includes(encodeURIComponent("01712345678")) ? [ORDER_ROW] : [],
      }),
    },
    {
      match: (url, method) => method === "GET" && url.includes("/rest/v1/order_items?"),
      respond: () => ({ status: 200, body: [ITEM_ROW] }),
    },
  ]);

  const success = await POST(
    trackRequest({ orderNumber: "jv-261124-7788", orderPhone: "+880 1712345678" }),
  );
  assert.equal(success.status, 200);
  const successBody = await success.json();
  assert.equal(successBody.found, true);
  assert.equal(successBody.order.orderNumber, "JV-261124-7788");

  const wrongPhone = await POST(
    trackRequest({ orderNumber: "JV-261124-7788", orderPhone: "01812345678" }),
  );
  assert.equal(wrongPhone.status, 404);
  assert.equal((await wrongPhone.json()).found, false);
  restoreEnv();
});

await run.test("valid formats are still enforced (400 without leaking internals)", async () => {
  restoreEnv = withEnv({});
  installFetchMock([]);
  const badOrder = await POST(
    trackRequest({ orderNumber: "ABC-123", orderPhone: "01712345678" }),
  );
  assert.equal(badOrder.status, 400);

  const badPhone = await POST(
    trackRequest({ orderNumber: "JV-261124-7789", orderPhone: "12345" }),
  );
  assert.equal(badPhone.status, 400);

  const missing = await POST(trackRequest({ orderNumber: "JV-261124-7789" }));
  assert.equal(missing.status, 400);

  assertSafeUserPayload(await badOrder.json());
  assertSafeUserPayload(await badPhone.json());
  restoreEnv();
});

run.summary("JV-P4-005");
