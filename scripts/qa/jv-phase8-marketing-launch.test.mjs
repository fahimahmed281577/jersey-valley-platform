/**
 * PHASE 8 — MARKETING, CAPI, BRANDED EMAILS & LAUNCH READINESS QA SUITE
 *
 * Covers:
 * 1. Meta CAPI SHA-256 PII normalization/hashing (`8801...` phone, lowercased email,
 *    `bd` country) and matching `event_id` deduplication structure.
 * 2. Branded Resend email HTML templates strictly escape malicious `<script>` and
 *    HTML characters in customer names, addresses, and courier fields.
 * 3. Product JSON-LD escapes `</script>` cleanly and computes `BDT` offer + `aggregateRating`.
 * 4. `robots.ts` strictly disallows `/admin` and `/api`.
 */

import assert from "node:assert/strict";
import crypto from "node:crypto";
import { createRunner } from "./harness.mjs";

const metaCapi = await import("@/lib/meta-capi");
const emailService = await import("@/lib/email-service");
const structuredData = await import("@/lib/structured-data");
const robotsModule = await import("@/app/robots");

const runner = createRunner();
const run = runner.test;

function sha256(str) {
  return crypto.createHash("sha256").update(str, "utf8").digest("hex");
}

run("1. Meta CAPI normalizes & SHA-256 hashes PII (8801... phone, email, country 'bd') with event_id deduplication", () => {
  const payload = metaCapi.buildMetaCapiPayload({
    eventName: "Purchase",
    eventId: "JV-2026-9999",
    eventSourceUrl: "https://jersey-valley-platform.vercel.app/checkout",
    valueBDT: 1490,
    contentIds: ["prod-1", "prod-2"],
    numItems: 3,
    customer: {
      phone: "01701454828",
      email: "  Fahim@Example.COM ",
      fullName: "Fahim Ahmed",
      city: "Sylhet",
    },
    clientIpAddress: "103.120.1.1",
    clientUserAgent: "Mozilla/5.0",
    fbp: "fb.1.1234567890.987654321",
    testEventCode: "TEST12345",
  });

  assert.equal(payload.test_event_code, "TEST12345");
  assert.ok(Array.isArray(payload.data) && payload.data.length === 1);
  const evt = payload.data[0];

  assert.equal(evt.event_name, "Purchase");
  assert.equal(evt.event_id, "JV-2026-9999");
  assert.equal(evt.custom_data.currency, "BDT");
  assert.equal(evt.custom_data.value, 1490);
  assert.deepEqual(evt.user_data.ph, [sha256("8801701454828")]);
  assert.deepEqual(evt.user_data.em, [sha256("fahim@example.com")]);
  assert.deepEqual(evt.user_data.fn, [sha256("fahim")]);
  assert.deepEqual(evt.user_data.ct, [sha256("sylhet")]);
  assert.deepEqual(evt.user_data.country, [sha256("bd")]);
  assert.equal(evt.user_data.fbp, "fb.1.1234567890.987654321");
});

run("2. Branded email HTML templates escape malicious <script> & HTML injection", () => {
  const maliciousName = `<script>alert("xss")</script> & <b>Fahim</b>`;
  const maliciousAddr = `House 1 <img src=x onerror=alert(1)>`;

  const confirmHtml = emailService.buildOrderConfirmationEmailHtml({
    toEmail: "test@example.com",
    orderNumber: "JV-2026-1001",
    customerName: maliciousName,
    orderPhone: "01701454828",
    deliveryAddress: maliciousAddr,
    deliveryZoneLabel: "Inside Sylhet",
    paymentMethodLabel: "Cash on Delivery",
    paymentStatusLabel: "Cash on Delivery",
    subtotalBDT: 998,
    bundleDiscountBDT: 100,
    deliveryChargeBDT: 0,
    totalBDT: 898,
    items: [
      {
        name: "Real Madrid Home 25/26",
        size: "L",
        quantity: 2,
        lineSubtotalBDT: 998,
        customName: "<BELLINGHAM>",
        customNumber: "5",
      },
    ],
  });

  assert.equal(confirmHtml.includes("<script>"), false, "Raw <script> must be escaped");
  assert.equal(confirmHtml.includes("<img src=x"), false, "Raw <img> must be escaped");
  assert.ok(confirmHtml.includes("&lt;script&gt;alert(&quot;xss&quot;)&lt;/script&gt;"));
  assert.ok(confirmHtml.includes("/track-order"));

  const shippedHtml = emailService.buildOrderShippedEmailHtml({
    toEmail: "test@example.com",
    orderNumber: "JV-2026-1001",
    customerName: maliciousName,
    courierName: "Steadfast",
    trackingCode: "<SF-123>",
  });
  assert.equal(shippedHtml.includes("<script>"), false);
  assert.ok(shippedHtml.includes("&lt;SF-123&gt;"));
});

run("3. Product JSON-LD escapes </script> cleanly and computes BDT offer + aggregateRating", () => {
  const jsonLd = structuredData.buildProductJsonLd(
    {
      id: "11111111-1111-4111-8111-111111111111",
      slug: "real-madrid-home-25-26",
      name: "Real Madrid </script><script>alert(1)</script>",
      club: "Real Madrid",
      season: "2025/26",
      category: "club",
      categoryLabel: "Club Jerseys",
      priceBDT: 499,
      imageUrl: "/images/products/real-madrid-home-25-26.jpg",
      galleryImages: [],
      description: "Player edition jersey",
      sizes: ["M", "L"],
      availability: "in_stock",
      isConceptual: false,
      isDemoLocal: false,
      colourway: {
        primary: "#ffffff",
        secondary: "#0f282f",
        accent: "#02eff0",
        pattern: "solid",
      },
    },
    {
      rawUrl: "https://jersey-valley-platform.vercel.app",
      reviews: [{ rating: 5 }, { rating: 4 }, { rating: 5 }],
    },
  );

  assert.ok(jsonLd, "Expected Product JSON-LD object");
  assert.equal(jsonLd["@type"], "Product");
  assert.equal(jsonLd.offers.priceCurrency, "BDT");
  assert.equal(jsonLd.offers.price, 499);
  assert.deepEqual(jsonLd.aggregateRating, {
    "@type": "AggregateRating",
    ratingValue: 4.7,
    reviewCount: 3,
    bestRating: 5,
    worstRating: 1,
  });

  const serialized = structuredData.serializeJsonLd(jsonLd);
  assert.equal(serialized.includes("</script>"), false, "Must escape </script>");
  assert.ok(serialized.includes("\\u003c/script\\u003e"));
});

run("4. robots.ts strictly disallows /admin and /api", () => {
  const cfg = robotsModule.buildRobotsConfig({
    rawUrl: "https://jersey-valley-platform.vercel.app",
  });
  const rules = Array.isArray(cfg.rules) ? cfg.rules : [cfg.rules];
  const disallow = rules.flatMap((r) =>
    Array.isArray(r.disallow) ? r.disallow : r.disallow ? [r.disallow] : [],
  );
  assert.ok(disallow.includes("/admin"), "robots.txt must disallow /admin");
  assert.ok(disallow.includes("/api"), "robots.txt must disallow /api");
  assert.equal(cfg.sitemap, "https://jersey-valley-platform.vercel.app/sitemap.xml");
});

runner.summary("Phase 8 — Marketing, CAPI, Branded Emails & Launch Readiness");
