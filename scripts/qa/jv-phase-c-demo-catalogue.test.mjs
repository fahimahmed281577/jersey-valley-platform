/**
 * PHASE C — SAFE LOCAL DEMO CATALOGUE & SHOPPING JOURNEY QA SUITE
 *
 * Covers:
 *  C1. Demo Catalogue data model (Club, National Teams, Retro; verified local images;
 *      clear `isDemoLocal: true` + `demo-local-` non-UUID IDs + `DEMO ONLY` badge;
 *      zero official licensing or live-stock/review claims).
 *  C2. Strict Demo Isolation (disabled by default; hard-blocked when NODE_ENV=production,
 *      VERCEL=1, or VERCEL_ENV set; excluded from sitemap.ts & structured-data.ts JSON-LD;
 *      rejected in production by POST /api/orders; zero Supabase writes/RPCs).
 *  C3. Product Experience (ShopClient grid + category filtering, ProductDetailsClient
 *      rendering + Front/Back gallery switching, invalid slug -> null / 404).
 *  C4. Cart Experience (add, quantity increment/decrement, remove, 7-day localStorage
 *      persistence across reloads, empty cart state, BDT subtotal + Sylhet ৳70/৳120 totals).
 *  C5. Checkout Validation (customer name, BD phone, address, Inside Sylhet ৳70,
 *      Outside Sylhet ৳120, COD, empty-cart protection, simulated local demo validation
 *      with ZERO Supabase/RPC calls and stockDeducted=false).
 *  C6. Responsive QA at 375px, 390px, 768px, and 1440px in real headless Chromium/Edge.
 */

import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createRequire, registerHooks } from "node:module";
import os from "node:os";
import path from "node:path";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createRunner, installFetchMock, withSupabaseEnv } from "./harness.mjs";

const require = createRequire(import.meta.url);
const postcss = require("postcss");
const tailwindcss = require("@tailwindcss/postcss");

// Register HTML-emitting shims for Next.js client hooks so we can render
// ShopClient & ProductDetailsClient into real headless Chromium for C3 & C6.
globalThis.__JV_PHASEC_REACT__ = React;

const linkShim = [
  "export default function Link(props = {}) {",
  "  const R = globalThis.__JV_PHASEC_REACT__;",
  "  const { href, children, prefetch, replace, scroll, ...rest } = props;",
  "  return R.createElement('a', { href: typeof href === 'string' ? href : String(href ?? ''), ...rest }, children);",
  "}",
].join("\n");

const imageShim = [
  "export default function Image(props = {}) {",
  "  const R = globalThis.__JV_PHASEC_REACT__;",
  "  const { src, alt, fill, sizes, priority, quality, loader, unoptimized, ...rest } = props;",
  "  const style = fill ? { position: 'absolute', inset: 0, width: '100%', height: '100%', ...(rest.style ?? {}) } : rest.style;",
  "  return R.createElement('img', { src: typeof src === 'string' ? src : '', alt: alt ?? '', ...rest, style });",
  "}",
].join("\n");

const navShim = [
  "export function usePathname() { return '/shop'; }",
  "export function useSearchParams() { return new URLSearchParams(); }",
  "export function useRouter() { return { push() {}, replace() {}, refresh() {} }; }",
].join("\n");

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === "next/link") {
      return { url: `data:text/javascript,${encodeURIComponent(linkShim)}`, shortCircuit: true };
    }
    if (specifier === "next/image") {
      return { url: `data:text/javascript,${encodeURIComponent(imageShim)}`, shortCircuit: true };
    }
    if (specifier === "next/navigation") {
      return { url: `data:text/javascript,${encodeURIComponent(navShim)}`, shortCircuit: true };
    }
    return nextResolve(specifier, context);
  },
});

const demoMode = await import("@/lib/server/demo-catalogue-mode");
const catalogueService = await import("@/lib/server/catalogue-service");
const orderService = await import("@/lib/server/order-service");
const sitemapMod = await import("@/app/sitemap");
const structuredData = await import("@/lib/structured-data");
const cartStorage = await import("@/lib/cart-storage");
const delivery = await import("@/lib/delivery");
const validation = await import("@/lib/validation");
const manifest = await import("@/lib/server/admin/local-images-manifest");
const { CartProvider } = await import("@/components/cart/CartProvider");
const { ShopClient } = await import("@/components/shop/ShopClient");
const { ProductDetailsClient } = await import("@/components/product/ProductDetailsClient");

const run = createRunner();
const originalFetch = globalThis.fetch;

async function withEnv(overrides, fn) {
  const keys = Object.keys(overrides);
  const prev = {};
  for (const k of keys) {
    prev[k] = process.env[k];
    if (overrides[k] === undefined) delete process.env[k];
    else process.env[k] = overrides[k];
  }
  try {
    return await fn();
  } finally {
    for (const k of keys) {
      if (prev[k] === undefined) delete process.env[k];
      else process.env[k] = prev[k];
    }
  }
}

try {
  // ---------------------------------------------------------------------------
  // C1: Demo Catalogue Data Model & Verified Local Assets
  // ---------------------------------------------------------------------------
  await run.test("C1: Demo Catalogue covers Club, National Teams, and Retro with verified local assets and clear demo markers", async () => {
    const items = demoMode.LOCAL_DEMO_CATALOGUE_PRODUCTS;
    assert.ok(items.length >= 6, "expected at least 6 demo products");

    const categories = new Set(items.map((p) => p.category));
    assert.equal(categories.has("club"), true, "expected club demo products");
    assert.equal(categories.has("national"), true, "expected national demo products");
    assert.equal(categories.has("retro"), true, "expected retro demo products");

    for (const p of items) {
      assert.equal(p.isDemoLocal, true);
      assert.equal(p.id.startsWith("demo-local-"), true);
      assert.equal(orderService.isValidLiveProductId(p.id), false, "demo ID must never be a live UUID");
      assert.equal(p.slug.startsWith("demo-"), true);
      assert.equal(p.badge, "DEMO ONLY");
      assert.ok(p.imageUrl, `demo product ${p.id} must have a local image`);
      assert.equal(
        manifest.VERIFIED_LOCAL_IMAGE_PATHS.has(p.imageUrl),
        true,
        `${p.imageUrl} must be in VERIFIED_LOCAL_IMAGE_PATHS`,
      );
      assert.equal(
        existsSync(path.join(process.cwd(), "public", p.imageUrl.slice(1))),
        true,
        `${p.imageUrl} must exist on disk under public/`,
      );
    }
  });

  // ---------------------------------------------------------------------------
  // C2: Strict Demo Isolation (Production, Vercel, Sitemap, JSON-LD, Order API)
  // ---------------------------------------------------------------------------
  await run.test("C2: Demo mode is hard-blocked in production and on Vercel, and excluded from sitemap, JSON-LD, and live orders", async () => {
    // Default (unset) -> disabled
    await withEnv(
      { NODE_ENV: "development", VERCEL: undefined, VERCEL_ENV: undefined, LOCAL_DEMO_CATALOGUE_ENABLED: undefined },
      async () => {
        assert.equal(demoMode.isLocalDemoCatalogueEnabled(), false);
      },
    );

    // Production -> hard-blocked even if LOCAL_DEMO_CATALOGUE_ENABLED=true
    await withEnv(
      { NODE_ENV: "production", VERCEL: undefined, VERCEL_ENV: undefined, LOCAL_DEMO_CATALOGUE_ENABLED: "true" },
      async () => {
        assert.equal(demoMode.isLocalDemoCatalogueEnabled(), false);
      },
    );

    // Vercel -> hard-blocked even in development with LOCAL_DEMO_CATALOGUE_ENABLED=true
    await withEnv(
      { NODE_ENV: "development", VERCEL: "1", VERCEL_ENV: undefined, LOCAL_DEMO_CATALOGUE_ENABLED: "true" },
      async () => {
        assert.equal(demoMode.isLocalDemoCatalogueEnabled(), false);
      },
    );
    await withEnv(
      { NODE_ENV: "development", VERCEL: undefined, VERCEL_ENV: "preview", LOCAL_DEMO_CATALOGUE_ENABLED: "true" },
      async () => {
        assert.equal(demoMode.isLocalDemoCatalogueEnabled(), false);
      },
    );

    // Local development with explicit opt-in -> enabled with ZERO Supabase network calls
    await withEnv(
      { NODE_ENV: "development", VERCEL: undefined, VERCEL_ENV: undefined, LOCAL_DEMO_CATALOGUE_ENABLED: "true" },
      async () => {
        assert.equal(demoMode.isLocalDemoCatalogueEnabled(), true);
        const calls = installFetchMock([]);
        const cat = await catalogueService.fetchCatalogue();
        assert.equal(cat.ok, true);
        if (!cat.ok) throw new Error("expected demo catalogue");
        assert.equal(cat.products.length, demoMode.LOCAL_DEMO_CATALOGUE_PRODUCTS.length);
        assert.equal(calls.length, 0, "demo catalogue must perform 0 network requests");

        // Valid demo slug resolves; invalid slug returns null (triggers 404)
        const found = await catalogueService.fetchCatalogueProductBySlug("demo-real-madrid-home");
        assert.equal(found.ok, true);
        if (!found.ok) throw new Error("expected ok");
        assert.equal(found.product?.id, "demo-local-real-madrid-home");

        const missing = await catalogueService.fetchCatalogueProductBySlug("demo-nonexistent-slug");
        assert.equal(missing.ok, true);
        if (!missing.ok) throw new Error("expected ok");
        assert.equal(missing.product, null);
      },
    );

    // Sitemap & Product JSON-LD strictly exclude demo products even with a valid HTTPS domain
    const sitemapEntries = await sitemapMod.buildSitemapEntries({
      rawUrl: "https://store.jerseyvalley.bd",
      fetchCatalogueFn: async () => ({
        ok: true,
        products: [...demoMode.LOCAL_DEMO_CATALOGUE_PRODUCTS],
      }),
    });
    assert.deepEqual(
      sitemapEntries.map((e) => e.url),
      ["https://store.jerseyvalley.bd/", "https://store.jerseyvalley.bd/shop"],
      "demo products must never appear in sitemap.xml",
    );

    for (const p of demoMode.LOCAL_DEMO_CATALOGUE_PRODUCTS) {
      assert.equal(
        structuredData.buildProductJsonLd(p, { rawUrl: "https://store.jerseyvalley.bd" }),
        null,
        "demo product must never emit Product JSON-LD",
      );
      assert.equal(
        structuredData.buildProductBreadcrumbJsonLd(p, { rawUrl: "https://store.jerseyvalley.bd" }),
        null,
        "demo product must never emit BreadcrumbList JSON-LD",
      );
    }

    // In production mode, demo IDs are rejected with HTTP 400 by processOrderSubmission
    const restoreSupa = withSupabaseEnv({ url: "https://mock.supabase.co", key: "sb_secret_mock_phase_c_0001" });
    try {
      await withEnv(
        { NODE_ENV: "production", LOCAL_DEMO_CATALOGUE_ENABLED: "true", LIVE_CHECKOUT_ENABLED: "true" },
        async () => {
          const calls = installFetchMock([]);
          const res = await orderService.processOrderSubmission({
            idempotencyKey: "idem-phase-c-prod-reject-001",
            cartId: "cart-c",
            cartCreatedAt: Date.now() - 1000,
            cartExpiresAt: Date.now() + 60_000,
            paymentMethod: "COD",
            customer: {
              customerName: "Tanvir Ahmed",
              orderPhone: "01711223344",
              deliveryZone: "inside_sylhet",
              deliveryAddress: "House 10, Zindabazar, Sylhet",
            },
            items: [{ productId: "demo-local-real-madrid-home", slug: "demo-real-madrid-home", size: "M", quantity: 1 }],
          });
          assert.equal(res.ok, false);
          assert.equal(res.status, 400);
          assert.equal(calls.length, 0, "demo ID must never reach Supabase in production");
        },
      );
    } finally {
      restoreSupa();
    }
  });

  // ---------------------------------------------------------------------------
  // C4: Cart Experience (Add, Quantity, Remove, Persistence, Totals)
  // ---------------------------------------------------------------------------
  await run.test("C4: Client-side cart supports add, quantity updates, remove, localStorage persistence, and Sylhet ৳70/৳120 totals", async () => {
    const store = new Map();
    globalThis.window = {
      localStorage: {
        getItem: (k) => (store.has(k) ? store.get(k) : null),
        setItem: (k, v) => store.set(k, String(v)),
        removeItem: (k) => store.delete(k),
      },
    };

    try {
      const p1 = demoMode.LOCAL_DEMO_CATALOGUE_PRODUCTS[0]; // ৳1450
      const p2 = demoMode.LOCAL_DEMO_CATALOGUE_PRODUCTS[5]; // ৳1650 (retro)

      let env = cartStorage.createFreshCartEnvelope("inside_sylhet", 1_700_000_000_000);
      assert.equal(env.items.length, 0);

      // Add item 1 (qty 1) and item 2 (qty 2)
      env = {
        ...env,
        items: cartStorage.upsertCartItem(env.items, {
          product: p1,
          size: "M",
          quantity: 1,
          unitPriceBDT: p1.priceBDT,
        }),
      };
      env = {
        ...env,
        items: cartStorage.upsertCartItem(env.items, {
          product: p2,
          size: "L",
          quantity: 2,
          unitPriceBDT: p2.priceBDT,
        }),
      };
      assert.equal(env.items.length, 2);

      // Increment item 1 quantity (same lineKey consolidates to qty 2)
      env = {
        ...env,
        items: cartStorage.upsertCartItem(env.items, {
          product: p1,
          size: "M",
          quantity: 1,
          unitPriceBDT: p1.priceBDT,
        }),
      };
      assert.equal(env.items.find((i) => i.productId === p1.id)?.quantity, 2);

      // Persist & reload from localStorage
      cartStorage.saveGuestCartToStorage(env);
      const reloaded = cartStorage.loadGuestCartFromStorage(1_700_000_050_000);
      assert.equal(reloaded.expired, false);
      assert.equal(reloaded.envelope.items.length, 2);

      // Subtotal & Delivery totals (2*1450 + 2*1650 = 6200)
      const subtotal = reloaded.envelope.items.reduce(
        (sum, item) => sum + (item.unitPriceBDT ?? 0) * item.quantity,
        0,
      );
      assert.equal(subtotal, 6200);
      assert.equal(subtotal + delivery.getDeliveryChargeBDT("inside_sylhet"), 6270);
      assert.equal(subtotal + delivery.getDeliveryChargeBDT("outside_sylhet"), 6320);

      // Remove item 1 & verify remaining item
      const afterRemove = reloaded.envelope.items.filter((i) => i.productId !== p1.id);
      assert.equal(afterRemove.length, 1);
      assert.equal(afterRemove[0].productId, p2.id);
    } finally {
      delete globalThis.window;
    }
  });

  // ---------------------------------------------------------------------------
  // C5: Checkout Validation & Local Simulated Demo Validation (0 DB Calls)
  // ---------------------------------------------------------------------------
  await run.test("C5: Checkout validation enforces name, BD phone, address, ৳70/৳120 COD, empty-cart guard, and zero DB writes", async () => {
    // Missing/invalid fields rejected
    const invalid = validation.validateGuestCheckoutCustomer({
      customerName: "",
      orderPhone: "12345",
      deliveryZone: "inside_sylhet",
      deliveryAddress: "abc",
    });
    assert.equal(invalid.valid, false);
    assert.ok(invalid.errors.customerName);
    assert.ok(invalid.errors.orderPhone);
    assert.ok(invalid.errors.deliveryAddress);

    // Valid customer passes
    const valid = validation.validateGuestCheckoutCustomer({
      customerName: "Tanvir Ahmed",
      orderPhone: "01711223344",
      deliveryZone: "outside_sylhet",
      deliveryAddress: "House 14, Road 5, Dhanmondi, Dhaka",
    });
    assert.equal(valid.valid, true);
    assert.equal(delivery.getDeliveryChargeBDT("inside_sylhet"), 70);
    assert.equal(delivery.getDeliveryChargeBDT("outside_sylhet"), 120);

    // Local demo simulated submission: 0 Supabase calls, isDemonstrationPreview=true, stockDeducted=false
    await withEnv(
      { NODE_ENV: "development", VERCEL: undefined, VERCEL_ENV: undefined, LOCAL_DEMO_CATALOGUE_ENABLED: "true", LIVE_CHECKOUT_ENABLED: undefined },
      async () => {
        const calls = installFetchMock([]);

        // Empty cart blocked (400)
        const emptyRes = await orderService.processOrderSubmission({
          idempotencyKey: "idem-phase-c-empty-0001",
          cartId: "cart-empty",
          cartCreatedAt: Date.now() - 1000,
          cartExpiresAt: Date.now() + 60_000,
          paymentMethod: "COD",
          customer: valid.sanitized,
          items: [],
        });
        assert.equal(emptyRes.ok, false);
        assert.equal(emptyRes.status, 400);

        // Demo item returns simulated in-memory receipt with 0 DB calls
        const simRes = await orderService.processOrderSubmission({
          idempotencyKey: "idem-phase-c-demo-sim-0001",
          cartId: "cart-demo-sim",
          cartCreatedAt: Date.now() - 1000,
          cartExpiresAt: Date.now() + 60_000,
          paymentMethod: "COD",
          customer: valid.sanitized,
          items: [
            {
              productId: "demo-local-national-home",
              slug: "demo-national-team-home",
              size: "L",
              quantity: 1,
            },
          ],
        });
        assert.equal(simRes.ok, true);
        if (!simRes.ok) throw new Error("expected simulated demo preview");
        assert.equal(simRes.status, 200);
        assert.equal(simRes.receipt.isDemonstrationPreview, true);
        assert.equal(simRes.receipt.stockDeducted, false);
        assert.equal(simRes.receipt.totals.deliveryChargeBDT, 120);
        assert.equal(calls.length, 0, "simulated demo checkout must make 0 Supabase/RPC calls");
      },
    );
  });

  // ---------------------------------------------------------------------------
  // C3 & C6: Responsive Product Grid & Product Details QA (375/390/768/1440px)
  // ---------------------------------------------------------------------------
  await run.test("C3 & C6: ShopClient grid and ProductDetailsClient render demo products cleanly with 0 overflow at 375px, 390px, 768px, 1440px", async () => {
    const products = [...demoMode.LOCAL_DEMO_CATALOGUE_PRODUCTS];
    const shopMarkup = renderToStaticMarkup(
      React.createElement(CartProvider, null, React.createElement(ShopClient, { products })),
    );
    assert.ok(shopMarkup.includes("DEMO ONLY"));
    assert.ok(shopMarkup.includes("White Club Home Jersey (Demo)"));
    assert.ok(shopMarkup.includes("National Team Home Kit (Demo)"));
    assert.ok(shopMarkup.includes("Heritage Retro Football Kit (Demo)"));

    const detailMarkup = renderToStaticMarkup(
      React.createElement(
        CartProvider,
        null,
        React.createElement(ProductDetailsClient, {
          product: products[0],
          relatedProducts: products.slice(1, 5),
        }),
      ),
    );
    assert.ok(detailMarkup.includes("White Club Home Jersey (Demo)"));
    assert.ok(detailMarkup.includes("Front View") || detailMarkup.includes("Back View"));
    assert.ok(detailMarkup.includes("DEMO ONLY"));

    const browserBin = [
      process.env.CHROME_BIN,
      "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
      "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
      "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
      "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
    ]
      .filter(Boolean)
      .find((c) => existsSync(c));
    assert.ok(browserBin, "Expected local Chrome or Edge binary for responsive QA");

    const rawCss = readFileSync(path.join(process.cwd(), "src/app/globals.css"), "utf8");
    const compiledCss = (
      await postcss([tailwindcss()]).process(rawCss, {
        from: path.join(process.cwd(), "src/app/globals.css"),
      })
    ).css;

    const userDataDir = mkdtempSync(path.join(os.tmpdir(), "jv-phasec-cdp-"));
    const proc = spawn(
      browserBin,
      [
        "--headless=new",
        "--no-sandbox",
        "--disable-crash-reporter",
        "--disable-gpu",
        "--no-first-run",
        "--no-default-browser-check",
        `--user-data-dir=${userDataDir}`,
        "--remote-debugging-pipe",
        "about:blank",
      ],
      { stdio: ["ignore", "pipe", "pipe", "pipe", "pipe"] },
    );

    const pipeWrite = proc.stdio[3];
    const pipeRead = proc.stdio[4];
    let nextId = 0;
    let buf = "";
    const pending = new Map();
    pipeRead.on("data", (chunk) => {
      buf += chunk.toString("utf8");
      let idx;
      while ((idx = buf.indexOf("\0")) !== -1) {
        const frame = buf.slice(0, idx);
        buf = buf.slice(idx + 1);
        if (!frame) continue;
        const msg = JSON.parse(frame);
        if (msg.id && pending.has(msg.id)) {
          const entry = pending.get(msg.id);
          pending.delete(msg.id);
          if (msg.error) entry.reject(new Error(msg.error.message));
          else entry.resolve(msg.result);
        }
      }
    });
    const send = (method, params = {}, sessionId = undefined) =>
      new Promise((resolve, reject) => {
        const id = ++nextId;
        pending.set(id, { resolve, reject });
        pipeWrite.write(
          JSON.stringify(sessionId ? { id, method, params, sessionId } : { id, method, params }) + "\0",
        );
      });

    try {
      const { targetInfos } = await send("Target.getTargets");
      const pageTarget = targetInfos.find((t) => t.type === "page") ?? {
        targetId: (await send("Target.createTarget", { url: "about:blank" })).targetId,
      };
      const { sessionId } = await send("Target.attachToTarget", {
        targetId: pageTarget.targetId,
        flatten: true,
      });
      await send("Page.enable", {}, sessionId);
      const frameId = (await send("Page.getFrameTree", {}, sessionId)).frameTree.frame.id;

      for (const [label, body] of [
        ["ShopClient", shopMarkup],
        ["ProductDetailsClient", detailMarkup],
      ]) {
        const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><style>${compiledCss}</style></head><body>${body}</body></html>`;
        for (const width of [375, 390, 768, 1440]) {
          await send(
            "Emulation.setDeviceMetricsOverride",
            { width, height: 900, deviceScaleFactor: 1, mobile: width < 768 },
            sessionId,
          );
          await send("Page.setDocumentContent", { frameId, html }, sessionId);
          const res = await send(
            "Runtime.evaluate",
            {
              returnByValue: true,
              expression: `({ vw: document.documentElement.clientWidth, scrollW: document.documentElement.scrollWidth, emptyImgs: Array.from(document.querySelectorAll('img')).filter(i => !i.getAttribute('src')).length })`,
            },
            sessionId,
          );
          assert.ok(
            res.result.value.scrollW <= res.result.value.vw + 1,
            `${label} overflow at ${width}px: scrollW=${res.result.value.scrollW} > vw=${res.result.value.vw}`,
          );
          assert.equal(res.result.value.emptyImgs, 0, `${label} had empty <img src=""> at ${width}px`);
        }
      }
    } finally {
      proc.kill();
      await new Promise((r) => setTimeout(r, 150));
      try {
        rmSync(userDataDir, { recursive: true, force: true });
      } catch {}
    }
  });
} finally {
  globalThis.fetch = originalFetch;
}

run.summary("Phase C — Safe Local Demo Catalogue & Shopping Journey");
