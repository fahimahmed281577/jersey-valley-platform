/**
 * PHASE B — STOREFRONT QA REMEDIATION SUITE
 *
 * Covers all 7 priorities from the Full Storefront QA Audit:
 *  P1. Fail-closed `noindex, nofollow` metadata when `NEXT_PUBLIC_SITE_URL` is unset/invalid,
 *      while `robots.ts` stays crawlable (`allow: "/"`) and `sitemap.ts` stays empty.
 *  P2. Storefront `<Footer />` renders strictly verified info (brand, Shop, Track Order,
 *      Cash on Delivery, Inside Sylhet ৳70, Outside Sylhet ৳120, copyright) with zero
 *      invented contact/social details and zero horizontal overflow at 375/390/768/1440px.
 *  P3. Header navigation active state (`isNavItemActive`) highlights Home ONLY on `/`
 *      and accurately matches Shop, Club, National Teams, Retro, Track Order, and product pages.
 *  P4. Track Order UI removes raw `order_phone` database naming in favor of customer-friendly copy.
 *  P5. `/products/[slug]` distinguishes offline catalogue (`Catalogue Temporarily Unavailable`,
 *      `noindex, nofollow`) from genuinely missing products (`Product Not Found` + `notFound()` 404).
 *  P6. Zero empty `<img src="">` elements across homepage components and safe non-empty src guards.
 *  P7. `WhySection` uses eager loading + neutral placeholder gradient (no dark `bg-ink-deep` flash).
 */

import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createRequire, registerHooks } from "node:module";
import os from "node:os";
import path from "node:path";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createRunner } from "./harness.mjs";

const require = createRequire(import.meta.url);
const postcss = require("postcss");
const tailwindcss = require("@tailwindcss/postcss");

// Register HTML-emitting shims for `next/link` and `next/image` so we can
// verify rendered markup and real Chromium viewport overflow at 375/390/768/1440px.
globalThis.__JV_PHASEB_REACT__ = React;

const linkShim = [
  "export default function Link(props = {}) {",
  "  const R = globalThis.__JV_PHASEB_REACT__;",
  "  const { href, children, prefetch, replace, scroll, ...rest } = props;",
  "  return R.createElement('a', { href: typeof href === 'string' ? href : String(href ?? ''), ...rest }, children);",
  "}",
].join("\n");

const imageShim = [
  "export default function Image(props = {}) {",
  "  const R = globalThis.__JV_PHASEB_REACT__;",
  "  const { src, alt, fill, sizes, priority, quality, loader, unoptimized, ...rest } = props;",
  "  const style = fill ? { position: 'absolute', inset: 0, width: '100%', height: '100%', ...(rest.style ?? {}) } : rest.style;",
  "  return R.createElement('img', { src: typeof src === 'string' ? src : '', alt: alt ?? '', ...rest, style });",
  "}",
].join("\n");

const navShim = [
  "export function usePathname() { return '/shop'; }",
  "export function useSearchParams() { return new URLSearchParams(); }",
  "export function useRouter() { return { replace() {}, refresh() {}, push() {}, back() {}, prefetch() {} }; }",
  "export function notFound() { const e = new Error('NEXT_NOT_FOUND'); e.digest = 'NEXT_HTTP_ERROR_FALLBACK;404'; throw e; }",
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

const seoMetadata = await import("@/lib/seo-metadata");
const robotsMod = await import("@/app/robots");
const sitemapMod = await import("@/app/sitemap");
const { isNavItemActive } = await import("@/components/Header");
const { Footer } = await import("@/components/Footer");
const { Hero } = await import("@/components/home/Hero");
const { WhySection } = await import("@/components/home/WhySection");

const run = createRunner();

// -----------------------------------------------------------------------------
// P1: Premature Search Indexing Prevention (Fail-Closed noindex, nofollow)
// -----------------------------------------------------------------------------

await run.test("P1: resolveStorefrontRobots & page metadata fail closed to noindex, nofollow when NEXT_PUBLIC_SITE_URL is unset/invalid", async () => {
  for (const invalid of ["", "   ", "http://localhost:3000", "http://example.com", "not-a-url"]) {
    assert.deepEqual(seoMetadata.resolveStorefrontRobots({ rawUrl: invalid }), {
      index: false,
      follow: false,
    });
    assert.deepEqual(seoMetadata.buildHomepageMetadata({ rawUrl: invalid }).robots, {
      index: false,
      follow: false,
    });
    assert.deepEqual(seoMetadata.buildShopMetadata({ rawUrl: invalid }).robots, {
      index: false,
      follow: false,
    });
  }

  // Valid approved HTTPS production domain enables indexing
  const validDomain = "https://store.jerseyvalley.bd";
  assert.deepEqual(seoMetadata.resolveStorefrontRobots({ rawUrl: validDomain }), {
    index: true,
    follow: true,
  });
  assert.deepEqual(seoMetadata.buildHomepageMetadata({ rawUrl: validDomain }).robots, {
    index: true,
    follow: true,
  });

  // robots.ts stays crawlable (`allow: "/"`) so search engines can discover `noindex`,
  // while omitting `sitemap:` and keeping `sitemap.ts` empty without a verified domain.
  const robots = robotsMod.buildRobotsConfig({ rawUrl: "" });
  assert.equal(robots.sitemap, undefined);
  assert.equal(robots.rules[0].allow, "/");

  const sitemap = await sitemapMod.buildSitemapEntries({
    rawUrl: "",
    fetchCatalogueFn: async () => ({ ok: true, products: [] }),
  });
  assert.deepEqual(sitemap, []);
});

// -----------------------------------------------------------------------------
// P2: Storefront Footer Content & Responsive Zero-Overflow Check
// -----------------------------------------------------------------------------

await run.test("P2: Footer renders strictly verified info and zero horizontal overflow at 375px, 390px, 768px, and 1440px", async () => {
  const markup = renderToStaticMarkup(React.createElement(Footer));
  assert.ok(markup.includes("<footer"), "expected <footer> landmark");
  assert.ok(markup.includes("JERSEY"), "expected Jersey Valley brand");
  assert.ok(markup.includes('href="/shop"'), "expected Shop link");
  assert.ok(markup.includes('href="/track-order"'), "expected Track Order link");
  assert.ok(markup.includes("Cash on Delivery"), "expected Cash on Delivery copy");
  assert.ok(markup.includes("Inside Sylhet"), "expected Inside Sylhet label");
  assert.ok(markup.includes("৳70"), "expected ৳70 Inside Sylhet charge");
  assert.ok(markup.includes("Outside Sylhet"), "expected Outside Sylhet label");
  assert.ok(markup.includes("৳120"), "expected ৳120 Outside Sylhet charge");
  assert.ok(markup.includes("All rights reserved."), "expected copyright text");

  // Must NOT invent unverified contact/social/policy claims
  for (const forbidden of ["facebook.com", "instagram.com", "mailto:", "tel:", "Return Policy", "Privacy Policy"]) {
    assert.equal(
      markup.includes(forbidden),
      false,
      `Footer must not contain unverified "${forbidden}"`,
    );
  }

  // Real Chromium/Edge viewport check across 375px, 390px, 768px, 1440px
  const browserCandidates = [
    process.env.CHROME_BIN,
    "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
    "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
    "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
    "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
  ].filter(Boolean);
  const browserBin = browserCandidates.find((c) => existsSync(c));
  assert.ok(browserBin, "Expected local Chrome or Edge binary for viewport check");

  const rawCss = readFileSync(path.join(process.cwd(), "src/app/globals.css"), "utf8");
  const compiledCss = (
    await postcss([tailwindcss()]).process(rawCss, {
      from: path.join(process.cwd(), "src/app/globals.css"),
    })
  ).css;

  const combinedBody =
    renderToStaticMarkup(React.createElement(Hero)) +
    renderToStaticMarkup(React.createElement(WhySection)) +
    markup;

  const userDataDir = mkdtempSync(path.join(os.tmpdir(), "jv-phaseb-cdp-"));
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
    const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><style>${compiledCss}</style></head><body>${combinedBody}</body></html>`;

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
        `Horizontal overflow at ${width}px: scrollWidth=${res.result.value.scrollW} > clientWidth=${res.result.value.vw}`,
      );
      assert.equal(
        res.result.value.emptyImgs,
        0,
        `Expected 0 empty <img src=""> elements at ${width}px`,
      );
    }
  } finally {
    proc.kill();
    await new Promise((r) => setTimeout(r, 150));
    try {
      rmSync(userDataDir, { recursive: true, force: true });
    } catch {}
  }
});

// -----------------------------------------------------------------------------
// P3: Navigation Active State
// -----------------------------------------------------------------------------

await run.test("P3: isNavItemActive highlights Home ONLY on '/' and reflects actual routes accurately", async () => {
  // Homepage
  assert.equal(isNavItemActive("/", "/", null), true);
  assert.equal(isNavItemActive("/shop", "/", null), false);

  // Shop (all)
  assert.equal(isNavItemActive("/", "/shop", null), false);
  assert.equal(isNavItemActive("/shop", "/shop", null), true);
  assert.equal(isNavItemActive("/shop?category=club", "/shop", null), false);

  // Shop filtered by category
  assert.equal(isNavItemActive("/", "/shop", "club"), false);
  assert.equal(isNavItemActive("/shop", "/shop", "club"), false);
  assert.equal(isNavItemActive("/shop?category=club", "/shop", "club"), true);
  assert.equal(isNavItemActive("/shop?category=national", "/shop", "national"), true);
  assert.equal(isNavItemActive("/shop?category=retro", "/shop", "retro"), true);

  // Product detail highlights Shop, never Home
  assert.equal(isNavItemActive("/", "/products/real-madrid-home", null), false);
  assert.equal(isNavItemActive("/shop", "/products/real-madrid-home", null), true);

  // Track Order & Cart/Checkout never highlight Home
  assert.equal(isNavItemActive("/", "/track-order", null), false);
  assert.equal(isNavItemActive("/track-order", "/track-order", null), true);
  assert.equal(isNavItemActive("/", "/cart", null), false);
  assert.equal(isNavItemActive("/", "/checkout", null), false);
});

// -----------------------------------------------------------------------------
// P4: Clean Track Order Copy (No Raw `order_phone` in Customer UI)
// -----------------------------------------------------------------------------

await run.test("P4: Track Order customer-facing copy omits raw 'order_phone' and uses clear phone labels", async () => {
  const clientSrc = readFileSync(
    path.join(process.cwd(), "src/components/track-order/TrackOrderClient.tsx"),
    "utf8",
  );
  const pageSrc = readFileSync(
    path.join(process.cwd(), "src/app/(storefront)/track-order/page.tsx"),
    "utf8",
  );

  assert.equal(clientSrc.includes("order_phone"), false, "TrackOrderClient.tsx must not expose order_phone");
  assert.equal(pageSrc.includes("order_phone"), false, "track-order/page.tsx must not expose order_phone");
  assert.ok(clientSrc.includes('label="Customer Phone Number *"'));
  assert.ok(clientSrc.includes('"Phone number is required."'));
});

// -----------------------------------------------------------------------------
// P5: Product Page 404 vs Catalogue Offline Distinction
// -----------------------------------------------------------------------------

await run.test("P5: Product route distinguishes catalogue-unavailable metadata from confirmed 404 missing product", async () => {
  const unavailableMeta = seoMetadata.buildProductUnavailableMetadata();
  assert.equal(unavailableMeta.title, "Catalogue Temporarily Unavailable");
  assert.deepEqual(unavailableMeta.robots, { index: false, follow: false });

  const notFoundMeta = seoMetadata.buildProductMetadata(null);
  assert.equal(notFoundMeta.title, "Product Not Found");
  assert.deepEqual(notFoundMeta.robots, { index: false, follow: false });

  const productPageSrc = readFileSync(
    path.join(process.cwd(), "src/app/(storefront)/products/[slug]/page.tsx"),
    "utf8",
  );
  assert.ok(productPageSrc.includes("buildProductUnavailableMetadata()"));
  assert.ok(productPageSrc.includes("if (!result.product) {\n    notFound();\n  }"));
});

// -----------------------------------------------------------------------------
// P6 & P7: Zero Empty Images & Improved WhySection Lazy Loading
// -----------------------------------------------------------------------------

await run.test("P6 & P7: Homepage components have no empty image srcs and WhySection uses eager loading with neutral placeholder", async () => {
  const whyMarkup = renderToStaticMarkup(React.createElement(WhySection));
  assert.equal(whyMarkup.includes('src=""'), false);
  assert.equal(whyMarkup.includes('loading="eager"'), true);
  assert.equal(whyMarkup.includes("bg-ink-deep"), false, "WhySection cards should not flash dark bg-ink-deep");
  assert.equal(whyMarkup.includes("from-bone"), true);
});

run.summary("Phase B — Storefront QA Remediation");
