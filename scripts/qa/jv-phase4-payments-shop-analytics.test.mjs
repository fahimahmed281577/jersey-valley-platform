/**
 * Phase 4 QA Suite — Manual MFS Payments (bKash/Nagad), Public Tracking Privacy,
 * URL-Synced Shop Filters, and Meta Pixel Analytics No-Op & Demo Guards.
 */
import assert from "node:assert/strict";
import { createRunner } from "./harness.mjs";
import { ALL_CONCEPT_PRODUCTS } from "@/lib/concepts";
import {
  getAvailablePaymentMethods,
  isValidTrxId,
  normalizeTrxId,
} from "@/lib/payment-config";
import {
  lookupOrderByIdAndPhone,
  processOrderSubmission,
} from "@/lib/server/order-service";
import {
  buildShopFilterUrl,
  parseShopFilterParams,
} from "@/lib/shop-filters";
import {
  isMetaPixelConfigured,
  trackAddToCart,
  trackInitiateCheckout,
  trackPageView,
  trackPurchase,
  trackViewContent,
} from "@/lib/analytics";

const run = createRunner();

console.log("\nPhase 4 — Manual MFS Payments, Shop URL Sync & Meta Pixel QA\n");

function baseCustomer() {
  return {
    customerName: "Phase Four Buyer",
    orderPhone: "01712345678",
    deliveryZone: "inside_sylhet",
    deliveryAddress: "House 12, Zindabazar Main Road, Sylhet",
  };
}

function demoItem() {
  const first = ALL_CONCEPT_PRODUCTS[0];
  return {
    productId: first.id,
    slug: first.slug,
    size: "M",
    quantity: 1,
  };
}

await run.test("payment-config never fabricates bKash/Nagad numbers in live mode", () => {
  const prevBkash = process.env.NEXT_PUBLIC_BKASH_NUMBER;
  const prevNagad = process.env.NEXT_PUBLIC_NAGAD_NUMBER;
  delete process.env.NEXT_PUBLIC_BKASH_NUMBER;
  delete process.env.NEXT_PUBLIC_NAGAD_NUMBER;

  try {
    const liveMethods = getAvailablePaymentMethods(false);
    assert.deepEqual(
      liveMethods.map((m) => m.code),
      ["COD"],
    );

    const demoMethods = getAvailablePaymentMethods(true);
    assert.deepEqual(
      demoMethods.map((m) => m.code),
      ["COD", "BKASH", "NAGAD"],
    );
    assert.ok(
      demoMethods
        .filter((m) => m.code !== "COD")
        .every((m) => m.isDemoPlaceholder === true && m.number?.includes("(Demo)")),
    );
  } finally {
    if (prevBkash !== undefined) process.env.NEXT_PUBLIC_BKASH_NUMBER = prevBkash;
    if (prevNagad !== undefined) process.env.NEXT_PUBLIC_NAGAD_NUMBER = prevNagad;
  }
});

await run.test("TrxID normalization and validation work strictly", () => {
  assert.equal(normalizeTrxId(" bka89x72pq "), "BKA89X72PQ");
  assert.equal(isValidTrxId("BKA89X72PQ"), true);
  assert.equal(isValidTrxId("123"), false);
  assert.equal(isValidTrxId("BAD-TRX!"), false);
});

await run.test("COD order submission still succeeds with zero manual payment fields", async () => {
  const res = await processOrderSubmission({
    idempotencyKey: `jv-p4-cod-${Date.now()}`,
    cartId: "cart-p4-cod",
    cartCreatedAt: Date.now(),
    cartExpiresAt: Date.now() + 60_000,
    customer: baseCustomer(),
    paymentMethod: "COD",
    items: [demoItem()],
  });
  assert.equal(res.ok, true);
  if (res.ok) {
    assert.equal(res.receipt.paymentMethod, "Cash on Delivery");
    assert.equal(res.receipt.paymentStatus, "unpaid");
  }
});

await run.test("bKash submission rejects missing TrxID, sender number, or screenshot", async () => {
  const res = await processOrderSubmission({
    idempotencyKey: `jv-p4-bkash-bad-${Date.now()}`,
    cartId: "cart-p4-bkash-bad",
    cartCreatedAt: Date.now(),
    cartExpiresAt: Date.now() + 60_000,
    customer: baseCustomer(),
    paymentMethod: "BKASH",
    paymentProof: {
      senderNumber: "12345",
      trxId: "NO",
      screenshotUrl: "",
    },
    items: [demoItem()],
  });
  assert.equal(res.ok, false);
  if (!res.ok) {
    assert.equal(res.status, 400);
    assert.ok(res.fieldErrors?.paymentSenderNumber);
    assert.ok(res.fieldErrors?.paymentTrxId);
    assert.ok(res.fieldErrors?.paymentScreenshot);
  }
});

await run.test("valid bKash Demo submission succeeds and /track-order never leaks sender or screenshot", async () => {
  const res = await processOrderSubmission({
    idempotencyKey: `jv-p4-bkash-ok-${Date.now()}`,
    cartId: "cart-p4-bkash-ok",
    cartCreatedAt: Date.now(),
    cartExpiresAt: Date.now() + 60_000,
    customer: baseCustomer(),
    paymentMethod: "BKASH",
    paymentProof: {
      senderNumber: "01811223344",
      trxId: "bka89x72pq",
      screenshotUrl: "demo://payment-proofs/2026-11-29/sample.jpg",
    },
    items: [demoItem()],
  });
  assert.equal(res.ok, true);
  if (!res.ok) return;

  assert.equal(res.receipt.paymentMethod, "bKash");
  assert.equal(res.receipt.paymentMethodCode, "BKASH");
  assert.equal(res.receipt.paymentStatus, "pending_verification");

  const tracked = await lookupOrderByIdAndPhone({
    orderNumber: res.receipt.orderNumber,
    orderPhone: "01712345678",
  });
  assert.equal(tracked.found, true);
  assert.ok(tracked.order);

  const serialized = JSON.stringify(tracked.order);
  assert.ok(!serialized.includes("01811223344"), "must not leak payment_sender_number");
  assert.ok(
    !serialized.includes("payment-proofs/2026-11-29/sample.jpg"),
    "must not leak payment_screenshot_url",
  );
  assert.ok(!serialized.includes("paymentSenderNumber"));
  assert.ok(!serialized.includes("paymentScreenshotUrl"));
});

await run.test("Shop URL filter parser & serializer handle category, size, sort, and q cleanly", () => {
  const parsed = parseShopFilterParams(
    new URLSearchParams("category=club,invalid&size=m,L,99XL&sort=price-asc&q=Madrid"),
  );
  assert.deepEqual(parsed.categories, ["club"]);
  assert.deepEqual(parsed.sizes, ["M", "L"]);
  assert.equal(parsed.sort, "price-asc");
  assert.equal(parsed.q, "Madrid");

  assert.equal(
    buildShopFilterUrl(parsed),
    "/shop?category=club&size=M%2CL&sort=price-asc&q=Madrid",
  );
  assert.equal(
    buildShopFilterUrl({ categories: [], sizes: [], sort: "featured", q: "" }),
    "/shop",
  );
});

await run.test("Meta Pixel analytics safely no-ops when NEXT_PUBLIC_META_PIXEL_ID is unset", () => {
  const prev = process.env.NEXT_PUBLIC_META_PIXEL_ID;
  delete process.env.NEXT_PUBLIC_META_PIXEL_ID;
  try {
    assert.equal(isMetaPixelConfigured(), false);
    assert.equal(trackPageView(), false);
    assert.equal(
      trackViewContent({
        contentId: "p1",
        contentName: "Test Jersey",
        contentCategory: "Club",
        value: 1450,
      }),
      false,
    );
    assert.equal(
      trackAddToCart({
        contentId: "p1",
        contentName: "Test Jersey",
        value: 1450,
        numItems: 1,
      }),
      false,
    );
    assert.equal(
      trackInitiateCheckout({
        value: 1450,
        numItems: 1,
        contentIds: ["p1"],
      }),
      false,
    );
    assert.equal(
      trackPurchase({
        orderRef: "JV-261129-ABCD",
        value: 1520,
        numItems: 1,
        contentIds: ["p1"],
      }),
      false,
    );
  } finally {
    if (prev !== undefined) process.env.NEXT_PUBLIC_META_PIXEL_ID = prev;
  }
});

await run.test("Meta Pixel Demo Mode guard blocks InitiateCheckout and Purchase for demo orders", () => {
  const prev = process.env.NEXT_PUBLIC_META_PIXEL_ID;
  process.env.NEXT_PUBLIC_META_PIXEL_ID = "123456789012345";
  const calls = [];
  globalThis.window = {
    fbq: (...args) => calls.push(args),
    sessionStorage: {
      store: new Map(),
      getItem(k) {
        return this.store.get(k) ?? null;
      },
      setItem(k, v) {
        this.store.set(k, v);
      },
    },
  };

  try {
    assert.equal(isMetaPixelConfigured(), true);
    assert.equal(
      trackInitiateCheckout({
        value: 1450,
        numItems: 1,
        contentIds: ["demo-1"],
        isDemoMode: true,
      }),
      false,
    );
    assert.equal(
      trackPurchase({
        orderRef: "JV-DEMO-261129-1234",
        value: 1520,
        numItems: 1,
        contentIds: ["demo-1"],
      }),
      false,
    );
    assert.equal(calls.length, 0);

    // Live order fires Purchase once with eventID deduplication
    assert.equal(
      trackPurchase({
        orderRef: "JV-261129-9999",
        value: 1520,
        numItems: 1,
        contentIds: ["live-1"],
      }),
      true,
    );
    assert.equal(
      trackPurchase({
        orderRef: "JV-261129-9999",
        value: 1520,
        numItems: 1,
        contentIds: ["live-1"],
      }),
      false,
      "second Purchase call for same orderRef must be deduplicated",
    );
    assert.equal(calls.length, 1);
    assert.equal(calls[0][1], "Purchase");
    assert.equal(calls[0][2].currency, "BDT");
    assert.deepEqual(calls[0][3], { eventID: "JV-261129-9999" });
  } finally {
    delete globalThis.window;
    if (prev !== undefined) process.env.NEXT_PUBLIC_META_PIXEL_ID = prev;
    else delete process.env.NEXT_PUBLIC_META_PIXEL_ID;
  }
});

await run.test("CSP conditionally permits Meta Pixel origins ONLY when NEXT_PUBLIC_META_PIXEL_ID is valid", async () => {
  const { buildContentSecurityPolicy } = await import("../../next.config.ts");

  const withoutPixel = buildContentSecurityPolicy({
    isProduction: true,
    metaPixelId: "",
  });
  assert.ok(!withoutPixel.includes("connect.facebook.net"));
  assert.ok(!withoutPixel.includes("www.facebook.com"));
  assert.ok(!withoutPixel.includes("blob:"));

  const withPixel = buildContentSecurityPolicy({
    isProduction: true,
    metaPixelId: "123456789012345",
  });
  assert.match(withPixel, /script-src[^;]*https:\/\/connect\.facebook\.net/);
  assert.match(withPixel, /img-src[^;]*https:\/\/www\.facebook\.com/);
  assert.match(withPixel, /connect-src[^;]*https:\/\/www\.facebook\.com/);
  assert.ok(!withPixel.includes("blob:"));
});

run.summary("Phase 4 QA");
