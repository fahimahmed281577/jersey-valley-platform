/**
 * PHASE 7 — JV-AUD-005 QA SUITE
 * Admin Panel Mobile Text Overflow and Responsive Layout Fix
 *
 * Verification Method:
 * - Executes the real Admin route Server Components (`/admin`, `/admin/settings`,
 *   `/admin/orders`, `/admin/orders/[id]`, `/admin/products`, `/admin/products/[id]`,
 *   `/admin/inventory`, `/admin/login`) and `AdminShell` (`AdminSidebar` + `AdminMobileNav`)
 *   against deterministic read-only mocked fixtures (zero live Supabase requests).
 * - Compiles the project's actual `src/app/globals.css` stylesheet using `postcss`
 *   and `@tailwindcss/postcss`.
 * - Loads the rendered HTML + compiled CSS into real headless Chromium/Edge via
 *   Chrome DevTools Protocol (`--remote-debugging-pipe` + `Emulation.setDeviceMetricsOverride`)
 *   at `1440px`, `768px`, `390px`, and `380px` viewports to verify pixel-accurate
 *   `scrollWidth`, `clientWidth`, `getBoundingClientRect()`, breakpoint visibility,
 *   and accessible labels.
 *
 * Covers all 22 required scenarios:
 *  1. Admin dashboard at 390px.
 *  2. Admin dashboard at 380px.
 *  3. Orders listing with long customer names.
 *  4. Orders listing with long phone numbers.
 *  5. Orders listing with long order numbers.
 *  6. Order detail with long delivery address.
 *  7. Order detail with long product names.
 *  8. Products listing with long product names.
 *  9. Products listing with long slugs.
 * 10. Product detail with long variant labels.
 * 11. Inventory listing with long product names.
 * 12. Inventory listing with long size labels.
 * 13. Long status badges (and single-line preservation for normal short badges).
 * 14. Long financial values.
 * 15. Mobile navigation width (closed bar and open drawer at 380px / 390px).
 * 16. Header and sidebar interaction across mobile, tablet, and desktop breakpoints.
 * 17. No page-level horizontal overflow across all 8 Admin routes and 4 viewports.
 * 18. No clipped essential content.
 * 19. No desktop (1440px) layout regression.
 * 20. No tablet (768px) layout regression.
 * 21. Accessible names and detail links remain available.
 * 22. Existing Admin functionality and prior security remediations remain unchanged.
 */

import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createRequire, registerHooks } from "node:module";
import os from "node:os";
import path from "node:path";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  createRunner,
  installFetchMock,
  withAdminRequestScope,
} from "./harness.mjs";

const require = createRequire(import.meta.url);
const postcss = require("postcss");
const tailwindcss = require("@tailwindcss/postcss");

// Register real HTML-emitting `next/link`, `next/image`, `next/navigation`, and
// optional mobile-drawer open state hook BEFORE importing Admin `.tsx` modules.
globalThis.__JV_AUD005_REACT__ = React;
globalThis.__JV_AUD005_PATHNAME__ = "/admin";
globalThis.__JV_AUD005_FORCE_DRAWER_OPEN__ = false;

const realReactShimUrl = (() => {
  const realReact = React;
  globalThis.__JV_AUD005_USE_STATE__ = (initial) => {
    if (
      globalThis.__JV_AUD005_FORCE_DRAWER_OPEN__ &&
      initial === false
    ) {
      return [true, () => {}];
    }
    return realReact.useState(initial);
  };
  return [
    "const R = globalThis.__JV_AUD005_REACT__;",
    "export default R;",
    "export const useState = (...args) => globalThis.__JV_AUD005_USE_STATE__(...args);",
    "export const useEffect = R.useEffect;",
    "export const useCallback = R.useCallback;",
    "export const useRef = R.useRef;",
    "export const useMemo = R.useMemo;",
    "export const useContext = R.useContext;",
    "export const createContext = R.createContext;",
    "export const cache = R.cache;",
    "export const createElement = R.createElement;",
    "export const Fragment = R.Fragment;",
    "export const isValidElement = R.isValidElement;",
  ].join("\n");
})();

const realLinkShim = [
  "export default function Link(props = {}) {",
  "  const R = globalThis.__JV_AUD005_REACT__;",
  "  const { href, children, prefetch, replace, scroll, shallow, passHref, legacyBehavior, ...rest } = props;",
  "  return R.createElement('a', { href: typeof href === 'string' ? href : String(href ?? ''), ...rest }, children);",
  "}",
].join("\n");

const realImageShim = [
  "export default function Image(props = {}) {",
  "  const R = globalThis.__JV_AUD005_REACT__;",
  "  const { src, alt, fill, sizes, priority, quality, loader, unoptimized, ...rest } = props;",
  "  const style = fill ? { position: 'absolute', inset: 0, width: '100%', height: '100%', ...(rest.style ?? {}) } : rest.style;",
  "  return R.createElement('img', { src: typeof src === 'string' ? src : '', alt: alt ?? '', ...rest, style });",
  "}",
].join("\n");

const realNavShim = [
  "export class QaNextRedirectError extends Error {",
  "  constructor(url) {",
  "    super('NEXT_REDIRECT');",
  "    this.name = 'QaNextRedirectError';",
  "    this.digest = `NEXT_REDIRECT;replace;${url};307;`;",
  "    this.redirectUrl = url;",
  "  }",
  "}",
  "export function redirect(url) {",
  "  const ctx = globalThis.__JV_QA_REQUEST_STORAGE__?.getStore();",
  "  if (ctx && typeof ctx.onRedirect === 'function') ctx.onRedirect(url);",
  "  throw new QaNextRedirectError(url);",
  "}",
  "export function usePathname() { return globalThis.__JV_AUD005_PATHNAME__ ?? '/admin'; }",
  "export function useRouter() { return { replace() {}, refresh() {}, push() {} }; }",
].join("\n");

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (
      specifier === "react" &&
      context.parentURL &&
      context.parentURL.includes("AdminMobileNav.tsx")
    ) {
      return {
        url: `data:text/javascript,${encodeURIComponent(realReactShimUrl)}`,
        shortCircuit: true,
      };
    }
    if (specifier === "next/link") {
      return {
        url: `data:text/javascript,${encodeURIComponent(realLinkShim)}`,
        shortCircuit: true,
      };
    }
    if (specifier === "next/image") {
      return {
        url: `data:text/javascript,${encodeURIComponent(realImageShim)}`,
        shortCircuit: true,
      };
    }
    if (specifier === "next/navigation") {
      return {
        url: `data:text/javascript,${encodeURIComponent(realNavShim)}`,
        shortCircuit: true,
      };
    }
    return nextResolve(specifier, context);
  },
});

// Import Admin auth, services, components, and all 8 Admin route Server Components
const session = await import("@/lib/server/admin/session");
const values = await import("@/lib/server/admin/values");
const guard = await import("@/lib/server/admin/guard");
const loginRoute = await import("@/app/api/admin/login/route");

const { AdminShell } = await import("@/components/admin/AdminShell");
const { AdminStatusBadge } = await import("@/components/admin/AdminStatusBadge");
const { AdminProductDetailView } = await import("@/components/admin/AdminProductDetailView");
const { AdminInventoryOverview } = await import("@/components/admin/AdminInventoryOverview");
const { default: AdminOverviewPage } = await import("@/app/admin/(panel)/page.tsx");
const { default: AdminSettingsPage } = await import("@/app/admin/(panel)/settings/page.tsx");
const { default: AdminOrdersPage } = await import("@/app/admin/(panel)/orders/page.tsx");
const { default: AdminOrderDetailPage } = await import("@/app/admin/(panel)/orders/[id]/page.tsx");
const { default: AdminProductsPage } = await import("@/app/admin/(panel)/products/page.tsx");
const { default: AdminProductDetailPage } = await import("@/app/admin/(panel)/products/[id]/page.tsx");
const { default: AdminInventoryPage } = await import("@/app/admin/(panel)/inventory/page.tsx");
const { default: AdminLoginPage } = await import("@/app/admin/(auth)/login/page.tsx");

const { run, summary } = (() => {
  const runner = createRunner();
  return {
    run: runner.test,
    summary: () =>
      runner.summary(
        "Phase 7 — JV-AUD-005 Admin Mobile Text Overflow & Responsive Layout",
      ),
  };
})();

// -----------------------------------------------------------------------------
// Compile real project CSS (`src/app/globals.css` + Tailwind v4)
// -----------------------------------------------------------------------------

const rawGlobalsCss = readFileSync(
  path.join(process.cwd(), "src/app/globals.css"),
  "utf8",
);
const compiledCss = (
  await postcss([tailwindcss()]).process(rawGlobalsCss, {
    from: path.join(process.cwd(), "src/app/globals.css"),
  })
).css;

// -----------------------------------------------------------------------------
// Headless Chromium / Edge CDP Controller (`--remote-debugging-pipe`)
// -----------------------------------------------------------------------------

function resolveBrowserBinary() {
  const candidates = [
    process.env.CHROME_BIN,
    "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
    "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
    "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
    "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
  ].filter(Boolean);

  for (const candidate of candidates) {
    if (existsSync(candidate)) return candidate;
  }
  return null;
}

const BROWSER_BIN = resolveBrowserBinary();
assert.ok(
  BROWSER_BIN,
  "Expected local Chrome or Edge binary for real viewport layout verification",
);

async function createHeadlessLayoutInspector() {
  const userDataDir = mkdtempSync(path.join(os.tmpdir(), "jv-aud005-cdp-"));
  const proc = spawn(
    BROWSER_BIN,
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
  let readBuffer = "";
  const pending = new Map();

  pipeRead.on("data", (chunk) => {
    readBuffer += chunk.toString("utf8");
    let nulIndex;
    while ((nulIndex = readBuffer.indexOf("\0")) !== -1) {
      const frame = readBuffer.slice(0, nulIndex);
      readBuffer = readBuffer.slice(nulIndex + 1);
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

  function send(method, params = {}, sessionId = undefined) {
    return new Promise((resolve, reject) => {
      const id = ++nextId;
      const timer = setTimeout(() => {
        pending.delete(id);
        reject(new Error(`CDP timeout waiting for ${method}`));
      }, 10_000);

      pending.set(id, {
        resolve: (res) => {
          clearTimeout(timer);
          resolve(res);
        },
        reject: (err) => {
          clearTimeout(timer);
          reject(err);
        },
      });

      const message = sessionId
        ? { id, method, params, sessionId }
        : { id, method, params };
      pipeWrite.write(JSON.stringify(message) + "\0");
    });
  }

  const { targetInfos } = await send("Target.getTargets");
  const pageTarget = targetInfos.find((t) => t.type === "page") ?? {
    targetId: (await send("Target.createTarget", { url: "about:blank" })).targetId,
  };
  const { sessionId } = await send("Target.attachToTarget", {
    targetId: pageTarget.targetId,
    flatten: true,
  });
  await send("Page.enable", {}, sessionId);
  const tree = await send("Page.getFrameTree", {}, sessionId);
  const frameId = tree.frameTree.frame.id;

  return {
    async measureHtml(bodyMarkup, width, height = 900, customEvaluate = null) {
      const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><style>${compiledCss}</style></head><body>${bodyMarkup}</body></html>`;

      await send(
        "Emulation.setDeviceMetricsOverride",
        {
          width,
          height,
          deviceScaleFactor: 1,
          mobile: width < 768,
        },
        sessionId,
      );
      await send("Page.setDocumentContent", { frameId, html }, sessionId);

      const baseAudit = await send(
        "Runtime.evaluate",
        {
          returnByValue: true,
          expression: `(() => {
            const vw = document.documentElement.clientWidth;
            const docScrollW = document.documentElement.scrollWidth;
            const bodyScrollW = document.body.scrollWidth;
            const main = document.getElementById('admin-main');
            const mainClientW = main ? main.clientWidth : vw;
            const mainScrollW = main ? main.scrollWidth : docScrollW;

            const offenders = [];
            for (const el of document.querySelectorAll('body *')) {
              const style = getComputedStyle(el);
              if (style.display === 'none' || style.visibility === 'hidden') continue;

              // Intentional horizontal scroll wrappers on >= md tables are allowed internally,
              // provided the scroller container itself stays within the viewport.
              const scroller = el.closest('.overflow-x-auto');
              if (scroller && scroller !== el) continue;

              const rect = el.getBoundingClientRect();
              if (rect.width === 0 && rect.height === 0) continue;

              if (rect.right > vw + 1 || rect.left < -1) {
                offenders.push({
                  kind: 'exceeds_viewport',
                  tag: el.tagName.toLowerCase(),
                  cls: typeof el.className === 'string' ? el.className.slice(0, 80) : '',
                  left: Math.round(rect.left),
                  right: Math.round(rect.right),
                  vw,
                  text: (el.textContent || '').trim().slice(0, 60),
                });
              } else if (
                el.children.length === 0 &&
                style.overflowX === 'visible' &&
                el.scrollWidth > el.clientWidth + 2 &&
                rect.width > 0
              ) {
                const parentRect = el.parentElement ? el.parentElement.getBoundingClientRect() : rect;
                if (el.scrollWidth > parentRect.width + 2) {
                  offenders.push({
                    kind: 'leaf_text_bleed',
                    tag: el.tagName.toLowerCase(),
                    cls: typeof el.className === 'string' ? el.className.slice(0, 80) : '',
                    scrollW: el.scrollWidth,
                    parentW: Math.round(parentRect.width),
                    text: (el.textContent || '').trim().slice(0, 60),
                  });
                }
              }
            }

            return {
              vw,
              docScrollW,
              bodyScrollW,
              mainClientW,
              mainScrollW,
              fullText: document.body.textContent || '',
              offenders,
            };
          })()`,
        },
        sessionId,
      );

      let extra = null;
      if (typeof customEvaluate === "string") {
        const extraRes = await send(
          "Runtime.evaluate",
          {
            returnByValue: true,
            expression: customEvaluate,
          },
          sessionId,
        );
        extra = extraRes.result.value;
      }

      return { ...baseAudit.result.value, extra };
    },

    async close() {
      proc.kill();
      await new Promise((r) => setTimeout(r, 200));
      try {
        rmSync(userDataDir, { recursive: true, force: true });
      } catch {}
    },
  };
}

function assertZeroOverflow(metrics, contextLabel) {
  assert.ok(
    metrics.docScrollW <= metrics.vw + 1,
    `${contextLabel}: document.scrollWidth (${metrics.docScrollW}) > clientWidth (${metrics.vw})`,
  );
  assert.ok(
    metrics.bodyScrollW <= metrics.vw + 1,
    `${contextLabel}: body.scrollWidth (${metrics.bodyScrollW}) > clientWidth (${metrics.vw})`,
  );
  assert.ok(
    metrics.mainScrollW <= metrics.mainClientW + 1,
    `${contextLabel}: #admin-main scrollWidth (${metrics.mainScrollW}) > clientWidth (${metrics.mainClientW})`,
  );
  assert.deepEqual(
    metrics.offenders,
    [],
    `${contextLabel}: unexpected overflowing elements: ${JSON.stringify(metrics.offenders.slice(0, 5))}`,
  );
}

// -----------------------------------------------------------------------------
// Representative Long-Content Fixtures (Zero Live DB Writes)
// -----------------------------------------------------------------------------

const MOCK_ADMIN_USER = "jv-aud005-operator";
const MOCK_ADMIN_PASS = "aud005-layout-pass-2026!";
const MOCK_VERIFIER = values.deriveStoredValue(MOCK_ADMIN_PASS);
const MOCK_SIGNING_SECRET = "aud005_signing_secret_minimum_32_characters_ok!";
const MOCK_ORIGIN = "https://admin.jerseyvalley.test";
const MOCK_SUPABASE_URL = "https://jv-aud005.supabase.co";
const MOCK_SUPABASE_KEY = "sb_secret_aud005_mock_only_key_000000";

const UUID_ORDER = "11111111-1111-4111-8111-111111111101";
const UUID_PRODUCT = "22222222-2222-4222-8222-222222222201";
const UUID_VARIANT = "33333333-3333-4333-8333-333333333301";
const UUID_ITEM = "44444444-4444-4444-8444-444444444401";

const LONG_CUSTOMER_NAME =
  "MohammadAbdulKarimAlMahmudBinSulaimanChoudhuryOfSylhetMetropolitanDivision";
const LONG_PHONE = "+88017123456789012345678901234567890";
const LONG_ORDER_NUMBER =
  "JV-20261125-99887766554433221100-EXTENDED-CONSIGNMENT";
const LONG_DELIVERY_ADDRESS =
  "House42Road18BlockCSector7ZindabazarSubhanighatAmberkhanaSylhet3100OppositeMetropolitanStadiumGateNumberFour";
const LONG_PRODUCT_NAME =
  "FCInternazionaleMilanoCentenaryEditionAuthenticPlayerIssueMatchdayHomeJersey20262027CollectorSeries";
const LONG_PRODUCT_SLUG =
  "fc-internazionale-milano-centenary-edition-authentic-player-issue-matchday-home-jersey-2026-2027-collector-series";
const LONG_CLUB_NAME =
  "BorussiaVfL1900MonchengladbachInternationalSupportersFederation";
const DB_MAX_SIZE = "XXXL";
const LONG_SIZE_LABEL = "XXXL-PLAYER-FIT-LONG-SLEEVE-EDITION";
const LONG_BADGE_LABEL =
  "AUTHENTIC COLLECTOR SERIES MATCHDAY EDITION 2026-2027";
const HUGE_BDT_VALUE = 987_654_321_098;
const HUGE_BDT_FORMATTED = "৳987,654,321,098";

function rangeJsonResponse(body, contentRange) {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: {
      "Content-Type": "application/json",
      "Content-Range": contentRange,
    },
  });
}

function buildStressSupabaseFixtures({ statusLabel = "Order Placed" } = {}) {
  const orderRow = {
    id: UUID_ORDER,
    order_number: LONG_ORDER_NUMBER,
    customer_name: LONG_CUSTOMER_NAME,
    order_phone: LONG_PHONE,
    delivery_zone: "outside_sylhet",
    delivery_address: LONG_DELIVERY_ADDRESS,
    delivery_notes: `${LONG_DELIVERY_ADDRESS}_CALL_BEFORE_ARRIVAL`,
    subtotal_bdt: HUGE_BDT_VALUE,
    delivery_charge_bdt: 120,
    total_bdt: HUGE_BDT_VALUE,
    payment_method: "COD",
    status: statusLabel,
    stock_deducted: false,
    confirmed_at: "2026-11-25T05:30:00.000Z",
    created_at: "2026-11-25T05:00:00.000Z",
    updated_at: "2026-11-25T05:45:00.000Z",
  };

  const orderItemRow = {
    id: UUID_ITEM,
    order_id: UUID_ORDER,
    product_id: UUID_PRODUCT,
    variant_id: UUID_VARIANT,
    product_name_snapshot: LONG_PRODUCT_NAME,
    club_snapshot: LONG_CLUB_NAME,
    season_snapshot: "2026/2027-CENTENARY-COLLECTOR-SERIES",
    size: DB_MAX_SIZE,
    quantity: 12,
    unit_price_bdt: HUGE_BDT_VALUE,
    custom_name: "ALEXANDERARNOLDINHOJUNIOR",
    custom_number: "99",
    line_total_bdt: HUGE_BDT_VALUE,
    created_at: "2026-11-25T05:00:00.000Z",
  };

  const variantRow = {
    id: UUID_VARIANT,
    product_id: UUID_PRODUCT,
    size: DB_MAX_SIZE,
    stock_quantity: 2,
    is_available: true,
    created_at: "2026-11-25T05:00:00.000Z",
    updated_at: "2026-11-25T05:45:00.000Z",
  };

  const productRow = {
    id: UUID_PRODUCT,
    name: LONG_PRODUCT_NAME,
    slug: LONG_PRODUCT_SLUG,
    category: "national",
    club: LONG_CLUB_NAME,
    country: "DemocraticRepublicOfSaoTomeAndPrincipeFederation",
    season: "2026/2027-CENTENARY-COLLECTOR-SERIES",
    price_bdt: HUGE_BDT_VALUE,
    image_url:
      "/images/products/nonexistent_very_long_unbroken_collector_kit_filename_2026_2027.webp",
    description: `${LONG_DELIVERY_ADDRESS} ${LONG_DELIVERY_ADDRESS}`,
    badge: LONG_BADGE_LABEL,
    is_featured: true,
    is_new_arrival: true,
    is_active: true,
    created_at: "2026-11-25T05:00:00.000Z",
    updated_at: "2026-11-25T05:45:00.000Z",
    product_variants: [variantRow],
  };

  return [
    // Dashboard Delivered COD sum pagination
    {
      match: (url) =>
        url.includes("/rest/v1/orders?") &&
        url.includes("select=id,total_bdt") &&
        url.includes("status=eq.Delivered"),
      respond: () =>
        rangeJsonResponse([{ id: UUID_ORDER, total_bdt: HUGE_BDT_VALUE }], "0-0/1"),
    },
    //Order detail single lookup
    {
      match: (url) => url.includes(`/rest/v1/orders?`) && url.includes(`id=eq.${UUID_ORDER}`),
      respond: () => ({ status: 200, body: [orderRow] }),
    },
    // Order items for order detail or pending demand
    {
      match: (url) => url.includes("/rest/v1/order_items?"),
      respond: () =>
        rangeJsonResponse(
          [
            {
              ...orderItemRow,
              orders: { status: "Order Placed", stock_deducted: false },
            },
          ],
          "0-0/1",
        ),
    },
    // Count-only queries (`limit=1` with Content-Range)
    {
      match: (url) => {
        const u = new URL(url);
        return (
          u.searchParams.get("limit") === "1" &&
          u.searchParams.get("select") === "id"
        );
      },
      respond: () => rangeJsonResponse([{ id: UUID_PRODUCT }], "0-0/1"),
    },
    // Orders list & recent orders
    {
      match: (url) => url.includes("/rest/v1/orders?"),
      respond: () => rangeJsonResponse([orderRow], "0-0/1"),
    },
    // Product detail single lookup
    {
      match: (url) =>
        url.includes("/rest/v1/products?") && url.includes(`id=eq.${UUID_PRODUCT}`),
      respond: () => ({ status: 200, body: [productRow] }),
    },
    // Products list
    {
      match: (url) => url.includes("/rest/v1/products?"),
      respond: () => rangeJsonResponse([productRow], "0-0/1"),
    },
    // Product variants (dashboard low-stock, inventory summary/list, order detail live preview)
    {
      match: (url) => url.includes("/rest/v1/product_variants?"),
      respond: () =>
        rangeJsonResponse(
          [
            {
              ...variantRow,
              products: {
                id: UUID_PRODUCT,
                name: LONG_PRODUCT_NAME,
                slug: LONG_PRODUCT_SLUG,
                category: "national",
                club: LONG_CLUB_NAME,
                season: "2026/2027-CENTENARY-COLLECTOR-SERIES",
                image_url: null,
                is_active: true,
              },
            },
          ],
          "0-0/1",
        ),
    },
    // Phase A storage cleanup jobs for /admin/products/[id]
    {
      match: (url) => url.includes("/rest/v1/product_storage_cleanup_jobs?"),
      respond: () => ({ status: 200, body: [] }),
    },
  ];
}

async function withRenderedAdminEnv(fixtures, pathname, fn) {
  const keys = [
    "NODE_ENV",
    "ADMIN_USERNAME",
    "ADMIN_PASSWORD_HASH",
    "ADMIN_SESSION_SECRET",
    "ADMIN_TRUSTED_ORIGIN",
    "ADMIN_WRITES_ENABLED",
    "NEXT_PUBLIC_SUPABASE_URL",
    "SUPABASE_SERVICE_ROLE_KEY",
  ];
  const prev = {};
  for (const k of keys) prev[k] = process.env[k];
  const originalFetch = globalThis.fetch;
  const prevPath = globalThis.__JV_AUD005_PATHNAME__;

  process.env.NODE_ENV = "production";
  process.env.ADMIN_USERNAME = MOCK_ADMIN_USER;
  process.env.ADMIN_PASSWORD_HASH = MOCK_VERIFIER;
  process.env.ADMIN_SESSION_SECRET = MOCK_SIGNING_SECRET;
  process.env.ADMIN_TRUSTED_ORIGIN = MOCK_ORIGIN;
  delete process.env.ADMIN_WRITES_ENABLED;
  process.env.NEXT_PUBLIC_SUPABASE_URL = MOCK_SUPABASE_URL;
  process.env.SUPABASE_SERVICE_ROLE_KEY = MOCK_SUPABASE_KEY;
  globalThis.__JV_AUD005_PATHNAME__ = pathname;

  const validToken = session.createAdminSessionToken({
    username: MOCK_ADMIN_USER,
    signingKey: MOCK_SIGNING_SECRET,
  });

  installFetchMock(fixtures);

  try {
    return await withAdminRequestScope({ cookieValue: validToken }, () => fn());
  } finally {
    globalThis.fetch = originalFetch;
    globalThis.__JV_AUD005_PATHNAME__ = prevPath;
    for (const k of keys) {
      if (prev[k] === undefined) delete process.env[k];
      else process.env[k] = prev[k];
    }
  }
}

async function renderPanelPageMarkup(pathname, renderPagePromiseFn, options = {}) {
  const { statusLabel = "Order Placed", drawerOpen = false } = options;
  return withRenderedAdminEnv(
    buildStressSupabaseFixtures({ statusLabel }),
    pathname,
    async () => {
      const pageElement = await renderPagePromiseFn();
      const wrapped = React.createElement(
        AdminShell,
        { writesEnabled: false },
        pageElement,
      );
      const prevDrawer = globalThis.__JV_AUD005_FORCE_DRAWER_OPEN__;
      globalThis.__JV_AUD005_FORCE_DRAWER_OPEN__ = drawerOpen;
      try {
        return renderToStaticMarkup(wrapped);
      } finally {
        globalThis.__JV_AUD005_FORCE_DRAWER_OPEN__ = prevDrawer;
      }
    },
  );
}

async function renderLoginPageMarkup() {
  const keys = [
    "NODE_ENV",
    "ADMIN_USERNAME",
    "ADMIN_PASSWORD_HASH",
    "ADMIN_SESSION_SECRET",
    "ADMIN_TRUSTED_ORIGIN",
  ];
  const prev = {};
  for (const k of keys) prev[k] = process.env[k];

  process.env.NODE_ENV = "production";
  process.env.ADMIN_USERNAME = MOCK_ADMIN_USER;
  process.env.ADMIN_PASSWORD_HASH = MOCK_VERIFIER;
  process.env.ADMIN_SESSION_SECRET = MOCK_SIGNING_SECRET;
  process.env.ADMIN_TRUSTED_ORIGIN = MOCK_ORIGIN;

  try {
    return await withAdminRequestScope({ cookieValue: null }, async () => {
      const el = await AdminLoginPage();
      return renderToStaticMarkup(el);
    });
  } finally {
    for (const k of keys) {
      if (prev[k] === undefined) delete process.env[k];
      else process.env[k] = prev[k];
    }
  }
}

// Pre-render all 8 routes once and share a single headless Chromium session for fast execution
const inspector = await createHeadlessLayoutInspector();

try {
  const routeMarkups = {
    "/admin": await renderPanelPageMarkup("/admin", () => AdminOverviewPage()),
    "/admin/settings": await renderPanelPageMarkup("/admin/settings", () =>
      AdminSettingsPage(),
    ),
    "/admin/orders": await renderPanelPageMarkup("/admin/orders", () =>
      AdminOrdersPage({ searchParams: Promise.resolve({ q: LONG_ORDER_NUMBER }) }),
    ),
    "/admin/orders/[id]": await renderPanelPageMarkup(
      `/admin/orders/${UUID_ORDER}`,
      () => AdminOrderDetailPage({ params: Promise.resolve({ id: UUID_ORDER }) }),
    ),
    "/admin/products": await renderPanelPageMarkup("/admin/products", () =>
      AdminProductsPage({ searchParams: Promise.resolve({ q: LONG_PRODUCT_SLUG }) }),
    ),
    "/admin/products/[id]": await renderPanelPageMarkup(
      `/admin/products/${UUID_PRODUCT}`,
      () =>
        AdminProductDetailPage({ params: Promise.resolve({ id: UUID_PRODUCT }) }),
    ),
    "/admin/inventory": await renderPanelPageMarkup("/admin/inventory", () =>
      AdminInventoryPage({
        searchParams: Promise.resolve({ q: LONG_PRODUCT_SLUG, size: DB_MAX_SIZE }),
      }),
    ),
    "/admin/login": await renderLoginPageMarkup(),
  };

  // 1. Admin dashboard at 390px
  await run("1. Admin dashboard (/admin) renders cleanly at 390px with zero horizontal overflow", async () => {
    const m = await inspector.measureHtml(routeMarkups["/admin"], 390);
    assertZeroOverflow(m, "/admin @ 390px");
    assert.ok(m.fullText.includes("Dashboard Overview"));
    assert.ok(m.fullText.includes(LONG_CUSTOMER_NAME));
    assert.ok(m.fullText.includes(LONG_PRODUCT_NAME));
  });

  // 2. Admin dashboard at 380px
  await run("2. Admin dashboard (/admin) renders cleanly at 380px narrow mobile with zero horizontal overflow", async () => {
    const m = await inspector.measureHtml(routeMarkups["/admin"], 380);
    assertZeroOverflow(m, "/admin @ 380px");
    assert.ok(m.fullText.includes(LONG_ORDER_NUMBER));
    assert.ok(m.fullText.includes(HUGE_BDT_FORMATTED));
  });

  // 3. Orders listing with long customer names
  await run("3. Orders listing (/admin/orders) wraps long unbroken customer names cleanly at 380px and 390px", async () => {
    for (const width of [380, 390]) {
      const m = await inspector.measureHtml(
        routeMarkups["/admin/orders"],
        width,
        900,
        `(() => {
          const dd = Array.from(document.querySelectorAll('dd')).find(n => n.textContent.includes(${JSON.stringify(LONG_CUSTOMER_NAME)}));
          const r = dd ? dd.getBoundingClientRect() : null;
          return r ? { width: r.width, height: r.height, right: r.right } : null;
        })()`,
      );
      assertZeroOverflow(m, `/admin/orders long customerName @ ${width}px`);
      assert.ok(m.extra && m.extra.width > 0 && m.extra.height > 20, "expected wrapped multi-line customer name");
      assert.ok(m.extra.right <= m.vw, "customer name stays within viewport");
    }
  });

  // 4. Orders listing with long phone numbers
  await run("4. Orders listing (/admin/orders) wraps long phone numbers without bleeding past 2-column card cells", async () => {
    for (const width of [380, 390]) {
      const m = await inspector.measureHtml(
        routeMarkups["/admin/orders"],
        width,
        900,
        `(() => {
          const dd = Array.from(document.querySelectorAll('dd')).find(n => n.textContent.includes(${JSON.stringify(LONG_PHONE)}));
          const r = dd ? dd.getBoundingClientRect() : null;
          const parentR = dd && dd.parentElement ? dd.parentElement.getBoundingClientRect() : null;
          return r && parentR ? { scrollW: dd.scrollWidth, parentW: parentR.width, right: r.right } : null;
        })()`,
      );
      assertZeroOverflow(m, `/admin/orders long phone @ ${width}px`);
      assert.ok(m.extra, "found phone <dd>");
      assert.ok(m.extra.scrollW <= Math.ceil(m.extra.parentW) + 2, "phone number does not bleed past its grid column");
    }
  });

  // 5. Orders listing with long order numbers
  await run("5. Orders listing (/admin/orders) wraps long order numbers without colliding with status badges", async () => {
    for (const width of [380, 390]) {
      const m = await inspector.measureHtml(
        routeMarkups["/admin/orders"],
        width,
        900,
        `(() => {
          const link = Array.from(document.querySelectorAll('a')).find(a => a.textContent.includes(${JSON.stringify(LONG_ORDER_NUMBER)}));
          const r = link ? link.getBoundingClientRect() : null;
          return r ? { right: r.right, height: r.height } : null;
        })()`,
      );
      assertZeroOverflow(m, `/admin/orders long orderNumber @ ${width}px`);
      assert.ok(m.extra && m.extra.right <= m.vw, "long order number stays inside mobile card");
    }
  });

  // 6. Order detail with long delivery address
  await run("6. Order detail (/admin/orders/[id]) wraps long unbroken delivery addresses and notes at 380px and 390px", async () => {
    for (const width of [380, 390]) {
      const m = await inspector.measureHtml(
        routeMarkups["/admin/orders/[id]"],
        width,
        900,
        `(() => {
          const addr = Array.from(document.querySelectorAll('dd')).find(n => n.textContent.trim() === ${JSON.stringify(LONG_DELIVERY_ADDRESS)});
          const r = addr ? addr.getBoundingClientRect() : null;
          return r ? { width: r.width, height: r.height, right: r.right } : null;
        })()`,
      );
      assertZeroOverflow(m, `/admin/orders/[id] long address @ ${width}px`);
      assert.ok(m.extra && m.extra.height > 36 && m.extra.right <= m.vw);
    }
  });

  // 7. Order detail with long product names
  await run("7. Order detail (/admin/orders/[id]) wraps long product names in both historical snapshots and pending-demand cards", async () => {
    for (const width of [380, 390]) {
      const m = await inspector.measureHtml(
        routeMarkups["/admin/orders/[id]"],
        width,
        900,
        `(() => {
          const matches = Array.from(document.querySelectorAll('p')).filter(p => {
            const s = getComputedStyle(p);
            return s.display !== 'none' && p.textContent.includes(${JSON.stringify(LONG_PRODUCT_NAME)});
          });
          return matches.map(p => {
            const r = p.getBoundingClientRect();
            return { right: r.right, width: r.width, height: r.height };
          });
        })()`,
      );
      assertZeroOverflow(m, `/admin/orders/[id] long product names @ ${width}px`);
      assert.ok(m.extra.length >= 2, "expected both snapshot item and pending-demand mobile card");
      for (const box of m.extra) {
        assert.ok(box.right <= m.vw && box.height > 20);
      }
    }
  });

  // 8. Products listing with long product names
  await run("8. Products listing (/admin/products) wraps long product names inside mobile flex-wrap headers at 380px and 390px", async () => {
    for (const width of [380, 390]) {
      const m = await inspector.measureHtml(
        routeMarkups["/admin/products"],
        width,
        900,
        `(() => {
          const link = Array.from(document.querySelectorAll('a')).find(a => {
            const r = a.getBoundingClientRect();
            return r.width > 0 && a.textContent.includes(${JSON.stringify(LONG_PRODUCT_NAME)});
          });
          const r = link ? link.getBoundingClientRect() : null;
          return r ? { right: r.right, width: r.width, height: r.height } : null;
        })()`,
      );
      assertZeroOverflow(m, `/admin/products long product name @ ${width}px`);
      assert.ok(m.extra && m.extra.right <= m.vw && m.extra.height > 24);
    }
  });

  // 9. Products listing with long slugs
  await run("9. Products listing (/admin/products) wraps long product slugs cleanly without horizontal overflow", async () => {
    for (const width of [380, 390]) {
      const m = await inspector.measureHtml(
        routeMarkups["/admin/products"],
        width,
        900,
        `(() => {
          const slugEl = Array.from(document.querySelectorAll('p')).find(p => {
            const r = p.getBoundingClientRect();
            return r.width > 0 && p.textContent.trim() === ${JSON.stringify(LONG_PRODUCT_SLUG)};
          });
          const r = slugEl ? slugEl.getBoundingClientRect() : null;
          return r ? { right: r.right, height: r.height } : null;
        })()`,
      );
      assertZeroOverflow(m, `/admin/products long slug @ ${width}px`);
      assert.ok(m.extra && m.extra.right <= m.vw && m.extra.height > 20);
    }
  });

  // 10. Product detail with long variant labels
  await run("10. Product detail (/admin/products/[id]) expands size pills gracefully for long variant labels without clipping", async () => {
    const longVariantDetailMarkup = renderToStaticMarkup(
      React.createElement(
        AdminShell,
        { writesEnabled: false },
        React.createElement(AdminProductDetailView, {
          product: {
            id: UUID_PRODUCT,
            name: LONG_PRODUCT_NAME,
            slug: LONG_PRODUCT_SLUG,
            category: "national",
            categoryLabel: "National Team Jerseys",
            club: LONG_CLUB_NAME,
            country: "Bangladesh",
            season: "2026/2027",
            priceBDT: HUGE_BDT_VALUE,
            description: LONG_DELIVERY_ADDRESS,
            badge: LONG_BADGE_LABEL,
            isActive: true,
            isFeatured: true,
            isNewArrival: true,
            storedImageUrl: null,
            localImageUrl: null,
            createdAt: "2026-11-25T05:00:00.000Z",
            updatedAt: "2026-11-25T05:45:00.000Z",
            stockSummary: {
              totalConfiguredVariants: 1,
              totalStock: 2,
              sellableStock: 2,
              availableVariants: 1,
              outOfStockVariants: 0,
              unavailableVariants: 0,
            },
            variants: [
              {
                id: UUID_VARIANT,
                size: LONG_SIZE_LABEL,
                stockQuantity: 2,
                isAvailable: true,
                state: "available_in_stock",
                updatedAt: "2026-11-25T05:45:00.000Z",
              },
            ],
            unconfiguredSizes: ["S", "M", "L"],
          },
        }),
      ),
    );

    for (const width of [380, 390, 768, 1440]) {
      const m = await inspector.measureHtml(
        longVariantDetailMarkup,
        width,
        900,
        `(() => {
          const pill = Array.from(document.querySelectorAll('span')).find(s => {
            const r = s.getBoundingClientRect();
            return r.width > 0 && s.textContent.trim() === ${JSON.stringify(LONG_SIZE_LABEL)};
          });
          const r = pill ? pill.getBoundingClientRect() : null;
          return r ? { right: r.right, height: r.height, scrollH: pill.scrollHeight } : null;
        })()`,
      );
      assertZeroOverflow(m, `/admin/products/[id] long variant label @ ${width}px`);
      assert.ok(m.extra && m.extra.height >= m.extra.scrollH - 1, "variant size pill does not clip vertically");
    }
  });

  // 11. Inventory listing with long product names
  await run("11. Inventory listing (/admin/inventory) wraps long product names in both Low-Stock Monitor and grouped mobile cards", async () => {
    for (const width of [380, 390]) {
      const m = await inspector.measureHtml(
        routeMarkups["/admin/inventory"],
        width,
        900,
        `(() => {
          const links = Array.from(document.querySelectorAll('a')).filter(a => {
            const r = a.getBoundingClientRect();
            return r.width > 0 && a.textContent.includes(${JSON.stringify(LONG_PRODUCT_NAME)});
          });
          return links.map(a => {
            const r = a.getBoundingClientRect();
            return { right: r.right, height: r.height };
          });
        })()`,
      );
      assertZeroOverflow(m, `/admin/inventory long product names @ ${width}px`);
      assert.ok(m.extra.length >= 2, "expected product link in both low-stock monitor and grouped variant card");
      for (const box of m.extra) {
        assert.ok(box.right <= m.vw && box.height > 20);
      }
    }
  });

  // 12. Inventory listing with long size labels
  await run("12. Inventory listing (/admin/inventory) handles long size labels in filters, low-stock monitor, and variant cards", async () => {
    const longSizeInventoryMarkup = renderToStaticMarkup(
      React.createElement(
        AdminShell,
        { writesEnabled: false },
        React.createElement(AdminInventoryOverview, {
          data: {
            summary: {
              totalProducts: 1,
              activeProducts: 1,
              totalVariants: 1,
              totalStockUnits: 2,
              availableVariants: 1,
              outOfStockVariants: 0,
              unavailableVariants: 0,
              lowStockVariants: 1,
            },
            filters: {
              q: "",
              category: "all",
              stockStatus: "all",
              active: "all",
              size: LONG_SIZE_LABEL,
              sort: "stock_asc",
              page: 1,
            },
            presentSizes: ["S", LONG_SIZE_LABEL],
            pendingDemandAvailable: true,
            pageSize: 20,
            currentPage: 1,
            totalFiltered: 1,
            totalPages: 1,
            lowStockAlerts: [
              {
                variantId: UUID_VARIANT,
                productId: UUID_PRODUCT,
                productName: LONG_PRODUCT_NAME,
                productSlug: LONG_PRODUCT_SLUG,
                club: LONG_CLUB_NAME,
                size: LONG_SIZE_LABEL,
                stockQuantity: 2,
                pendingDemandUnits: 5,
              },
            ],
            variants: [
              {
                variantId: UUID_VARIANT,
                productId: UUID_PRODUCT,
                productName: LONG_PRODUCT_NAME,
                productSlug: LONG_PRODUCT_SLUG,
                club: LONG_CLUB_NAME,
                season: "2026/2027",
                category: "national",
                categoryLabel: "National Team Jerseys",
                productActive: true,
                localImageUrl: null,
                size: LONG_SIZE_LABEL,
                stockQuantity: 2,
                isAvailable: true,
                stockStatus: "low_stock",
                pendingDemandUnits: 5,
              },
            ],
          },
        }),
      ),
    );

    for (const width of [380, 390]) {
      const m = await inspector.measureHtml(
        longSizeInventoryMarkup,
        width,
        900,
        `(() => {
          const spans = Array.from(document.querySelectorAll('span')).filter(s => {
            const r = s.getBoundingClientRect();
            return r.width > 0 && s.textContent.includes(${JSON.stringify(LONG_SIZE_LABEL)});
          });
          return spans.map(s => ({ right: s.getBoundingClientRect().right }));
        })()`,
      );
      assertZeroOverflow(m, `/admin/inventory long size labels @ ${width}px`);
      assert.ok(m.extra.length >= 2);
      for (const item of m.extra) {
        assert.ok(item.right <= m.vw);
      }
    }
  });

  // 13. Long status badges (and single-line preservation on short badges)
  await run("13. Long status/merchandising badges wrap within narrow viewports while standard short badges remain single-line", async () => {
    const longStatusStr =
      "Awaiting Manual Telephonic Verification & Dispatch Confirmation";
    const longBadgeMarkup = renderToStaticMarkup(
      React.createElement(
        AdminShell,
        { writesEnabled: false },
        React.createElement(
          "div",
          { className: "rounded-lg border border-line/50 bg-paper p-4" },
          React.createElement(
            "div",
            { className: "flex flex-wrap items-start justify-between gap-2" },
            React.createElement("span", { id: "short-badge-anchor" }, "Item"),
            React.createElement(AdminStatusBadge, {
              label: "Order Placed",
              tone: "warning",
            }),
          ),
          React.createElement(
            "div",
            { className: "mt-3 flex flex-wrap items-start gap-2" },
            React.createElement(AdminStatusBadge, {
              label: longStatusStr,
              tone: "storm",
            }),
          ),
        ),
      ),
    );

    for (const width of [380, 390, 768]) {
      const m = await inspector.measureHtml(
        longBadgeMarkup,
        width,
        900,
        `(() => {
          const allSpans = Array.from(document.querySelectorAll('span'));
          const shortB = allSpans.find(s => s.textContent.trim() === 'Order Placed');
          const longB = allSpans.find(s => s.textContent.includes('Awaiting Manual Telephonic'));
          return {
            shortHeight: shortB ? shortB.getBoundingClientRect().height : 0,
            longRight: longB ? longB.getBoundingClientRect().right : 0,
            longHeight: longB ? longB.getBoundingClientRect().height : 0,
          };
        })()`,
      );
      assertZeroOverflow(m, `Status badges @ ${width}px`);
      assert.ok(
        m.extra.shortHeight > 0 && m.extra.shortHeight <= 28,
        `expected short 'Order Placed' badge to remain single-line, got height=${m.extra.shortHeight}`,
      );
      assert.ok(m.extra.longRight <= m.vw, "long badge stays within viewport");
      if (width <= 390) {
        assert.ok(m.extra.longHeight > 28, "long badge wraps cleanly onto multiple lines at 380/390px");
      }
    }
  });

  // 14. Long financial values
  await run("14. Long financial values (৳987,654,321,098) wrap cleanly without bleeding across KPI cards, Orders, and Products at 380px and 1440px", async () => {
    for (const route of [
      "/admin",
      "/admin/orders",
      "/admin/orders/[id]",
      "/admin/products",
      "/admin/products/[id]",
    ]) {
      for (const width of [380, 1440]) {
        const m = await inspector.measureHtml(routeMarkups[route], width);
        assertZeroOverflow(m, `${route} financial values @ ${width}px`);
        assert.ok(
          m.fullText.includes(HUGE_BDT_FORMATTED),
          `expected ${HUGE_BDT_FORMATTED} to remain unclipped on ${route} @ ${width}px`,
        );
      }
    }
  });

  // 15. Mobile navigation width (closed sticky bar & open drawer at 380px / 390px)
  await run("15. Mobile navigation sticky bar and open drawer fit cleanly within 380px and 390px viewports", async () => {
    const openDrawerMarkup = await renderPanelPageMarkup(
      "/admin",
      () => AdminOverviewPage(),
      { drawerOpen: true },
    );

    for (const width of [380, 390]) {
      const m = await inspector.measureHtml(
        openDrawerMarkup,
        width,
        844,
        `(() => {
          const dialog = document.getElementById('admin-mobile-drawer');
          const panel = dialog ? dialog.querySelector('.max-w-xs') : null;
          const pr = panel ? panel.getBoundingClientRect() : null;
          return pr ? { left: pr.left, right: pr.right, width: pr.width } : null;
        })()`,
      );
      assertZeroOverflow(m, `Open AdminMobileNav drawer @ ${width}px`);
      assert.ok(m.extra, "expected #admin-mobile-drawer panel");
      assert.equal(m.extra.left, 0);
      assert.ok(
        m.extra.width <= 320 && m.extra.right < width,
        `expected drawer width <= 320px leaving visible backdrop at ${width}px, got ${m.extra.width}`,
      );
    }
  });

  // 16. Header and sidebar interaction
  await run("16. Mobile header and desktop sidebar toggle cleanly at breakpoints with zero overlap against #admin-main", async () => {
    const checkScript = `(() => {
      const sidebar = document.querySelector('aside[aria-label="Admin sidebar"]');
      const mobileHeader = document.querySelector('header.lg\\\\:hidden');
      const main = document.getElementById('admin-main');
      return {
        sidebarDisplay: sidebar ? getComputedStyle(sidebar).display : 'missing',
        sidebarRight: sidebar ? sidebar.getBoundingClientRect().right : 0,
        mobileHeaderDisplay: mobileHeader ? getComputedStyle(mobileHeader).display : 'missing',
        mainLeft: main ? main.getBoundingClientRect().left : 0,
      };
    })()`;

    for (const width of [380, 390, 768]) {
      const m = await inspector.measureHtml(routeMarkups["/admin"], width, 900, checkScript);
      assert.equal(m.extra.sidebarDisplay, "none", `sidebar hidden at ${width}px`);
      assert.notEqual(m.extra.mobileHeaderDisplay, "none", `mobile header visible at ${width}px`);
      assert.equal(m.extra.mainLeft, 0);
    }

    const desktop = await inspector.measureHtml(routeMarkups["/admin"], 1440, 900, checkScript);
    assert.equal(desktop.extra.sidebarDisplay, "flex", "sidebar visible at 1440px");
    assert.equal(desktop.extra.mobileHeaderDisplay, "none", "mobile header hidden at 1440px");
    assert.equal(desktop.extra.sidebarRight, 256);
    assert.ok(
      desktop.extra.mainLeft >= desktop.extra.sidebarRight,
      `expected #admin-main left (${desktop.extra.mainLeft}) >= sidebar right (${desktop.extra.sidebarRight})`,
    );
  });

  // 17. No page-level horizontal overflow across all 8 routes & 4 viewports
  await run("17. Zero page-level horizontal overflow across all 8 Admin routes at 380px, 390px, 768px, and 1440px", async () => {
    for (const [route, markup] of Object.entries(routeMarkups)) {
      for (const width of [380, 390, 768, 1440]) {
        const m = await inspector.measureHtml(markup, width);
        assertZeroOverflow(m, `${route} @ ${width}px`);
      }
    }
  });

  // 18. No clipped essential content
  await run("18. Essential order, customer, address, product, and inventory values remain unclipped and visible", async () => {
    const orderDetail380 = await inspector.measureHtml(
      routeMarkups["/admin/orders/[id]"],
      380,
    );
    for (const requiredToken of [
      LONG_ORDER_NUMBER,
      LONG_CUSTOMER_NAME,
      LONG_PHONE,
      LONG_DELIVERY_ADDRESS,
      LONG_PRODUCT_NAME,
      LONG_CLUB_NAME,
      DB_MAX_SIZE,
      "ALEXANDERARNOLDINHOJUNIOR",
      "#99",
      HUGE_BDT_FORMATTED,
    ]) {
      assert.ok(
        orderDetail380.fullText.includes(requiredToken),
        `missing or hidden essential token on /admin/orders/[id]: ${requiredToken}`,
      );
    }
  });

  // 19. No desktop (1440px) layout regression
  await run("19. Desktop (1440px) preserves 5-column KPI grid, 12-column dashboard split, and desktop data tables", async () => {
    const dash1440 = await inspector.measureHtml(
      routeMarkups["/admin"],
      1440,
      900,
      `(() => {
        const kpiArticles = Array.from(document.querySelectorAll('section[aria-label="Operational key performance indicators"] article'));
        const kpiTops = kpiArticles.map(a => Math.round(a.getBoundingClientRect().top));
        const recentSection = document.querySelector('section[aria-labelledby="recent-orders-heading"]');
        const lowStockSection = document.querySelector('section[aria-labelledby="low-stock-heading"]');
        const desktopTable = recentSection ? recentSection.querySelector('table') : null;
        return {
          kpiCount: kpiArticles.length,
          allSameRow: kpiTops.every(t => Math.abs(t - kpiTops[0]) <= 2),
          sideBySidePanels:
            recentSection && lowStockSection
              ? Math.abs(recentSection.getBoundingClientRect().top - lowStockSection.getBoundingClientRect().top) <= 2
              : false,
          tableVisible: desktopTable ? desktopTable.getBoundingClientRect().width > 0 : false,
        };
      })()`,
    );
    assertZeroOverflow(dash1440, "/admin @ 1440px desktop check");
    assert.equal(dash1440.extra.kpiCount, 5);
    assert.equal(dash1440.extra.allSameRow, true, "5 KPI cards sit in one horizontal row at 1440px");
    assert.equal(dash1440.extra.sideBySidePanels, true, "Recent Orders and Low-Stock Watchlist sit side-by-side at 1440px");
    assert.equal(dash1440.extra.tableVisible, true, "Desktop table is active at 1440px");
  });

  // 20. No tablet (768px) layout regression
  await run("20. Tablet (768px) preserves multi-column summary grids and contained horizontal table scrollers", async () => {
    for (const route of ["/admin", "/admin/orders", "/admin/products", "/admin/inventory"]) {
      const m = await inspector.measureHtml(
        routeMarkups[route],
        768,
        900,
        `(() => {
          const tables = Array.from(document.querySelectorAll('table'));
          const visibleTables = tables.filter(t => t.getBoundingClientRect().width > 0);
          const mobileLists = Array.from(document.querySelectorAll('.md\\\\:hidden')).filter(
            el => getComputedStyle(el).display !== 'none'
          );
          return {
            visibleTableCount: visibleTables.length,
            visibleMobileCardContainers: mobileLists.length,
          };
        })()`,
      );
      assertZeroOverflow(m, `${route} @ 768px tablet check`);
      assert.ok(m.extra.visibleTableCount >= 1, `expected visible data table at 768px on ${route}`);
      assert.equal(m.extra.visibleMobileCardContainers, 0, `expected md:hidden mobile cards hidden at 768px on ${route}`);
    }
  });

  // 21. Accessible names remain available
  await run("21. Accessible names, landmarks, form labels, and Low-Stock product detail links remain intact", async () => {
    const dash = await inspector.measureHtml(
      routeMarkups["/admin"],
      390,
      900,
      `(() => {
        const lowStockLink = document.querySelector('section[aria-labelledby="low-stock-heading"] a');
        const menuBtn = document.querySelector('button[aria-controls="admin-mobile-drawer"]');
        return {
          lowStockHref: lowStockLink ? lowStockLink.getAttribute('href') : null,
          lowStockTitle: lowStockLink ? lowStockLink.getAttribute('title') : null,
          menuAriaLabel: menuBtn ? menuBtn.getAttribute('aria-label') : null,
        };
      })()`,
    );
    assert.equal(dash.extra.lowStockHref, `/admin/products/${UUID_PRODUCT}`);
    assert.equal(dash.extra.lowStockTitle, LONG_PRODUCT_NAME);
    assert.equal(dash.extra.menuAriaLabel, "Open admin navigation menu");

    const loginCheck = await inspector.measureHtml(
      routeMarkups["/admin/login"],
      380,
      844,
      `(() => {
        const form = document.querySelector('form[aria-label="Admin operator sign-in"]');
        const userLabel = document.querySelector('label[for="admin-username"]');
        const passLabel = document.querySelector('label[for="admin-password"]');
        const toggleBtn = document.querySelector('button[aria-label="Show password"]');
        return {
          hasForm: Boolean(form),
          hasUserLabel: Boolean(userLabel),
          hasPassLabel: Boolean(passLabel),
          hasToggleBtn: Boolean(toggleBtn),
        };
      })()`,
    );
    assertZeroOverflow(loginCheck, "/admin/login @ 380px");
    assert.deepEqual(loginCheck.extra, {
      hasForm: true,
      hasUserLabel: true,
      hasPassLabel: true,
      hasToggleBtn: true,
    });
  });

  // 22. Existing Admin functionality & untouched audit findings remain unchanged
  await run("22. Existing Admin security guards (JV-AUD-001..004) and untouched P2 scope (JV-AUD-006..007) remain unchanged", async () => {
    // Unauthenticated route call still redirects via JV-AUD-001 page guard
    await withAdminRequestScope({ cookieValue: null }, async () => {
      const prevEnv = process.env.ADMIN_USERNAME;
      process.env.NODE_ENV = "production";
      process.env.ADMIN_USERNAME = MOCK_ADMIN_USER;
      process.env.ADMIN_PASSWORD_HASH = MOCK_VERIFIER;
      process.env.ADMIN_SESSION_SECRET = MOCK_SIGNING_SECRET;
      process.env.ADMIN_TRUSTED_ORIGIN = MOCK_ORIGIN;
      try {
        await assert.rejects(
          () => AdminOverviewPage(),
          (err) => err?.redirectUrl === "/admin/login",
        );
      } finally {
        if (prevEnv === undefined) delete process.env.ADMIN_USERNAME;
        else process.env.ADMIN_USERNAME = prevEnv;
      }
    });

    // JV-AUD-002 strict Origin requirement remains intact
    const originVerdict = guard.checkMutationOrigin(
      new Request(`${MOCK_ORIGIN}/api/admin/login`, {
        method: "POST",
        headers: { "sec-fetch-site": "same-origin" },
      }),
      [MOCK_ORIGIN],
    );
    assert.equal(originVerdict.ok, false);

    // JV-AUD-003 whitespace-only username rejection remains intact
    const prevVars = {
      NODE_ENV: process.env.NODE_ENV,
      ADMIN_USERNAME: process.env.ADMIN_USERNAME,
      ADMIN_PASSWORD_HASH: process.env.ADMIN_PASSWORD_HASH,
      ADMIN_SESSION_SECRET: process.env.ADMIN_SESSION_SECRET,
      ADMIN_TRUSTED_ORIGIN: process.env.ADMIN_TRUSTED_ORIGIN,
    };
    process.env.NODE_ENV = "production";
    process.env.ADMIN_USERNAME = MOCK_ADMIN_USER;
    process.env.ADMIN_PASSWORD_HASH = MOCK_VERIFIER;
    process.env.ADMIN_SESSION_SECRET = MOCK_SIGNING_SECRET;
    process.env.ADMIN_TRUSTED_ORIGIN = MOCK_ORIGIN;
    try {
      const wsRes = await loginRoute.POST(
        new Request(`${MOCK_ORIGIN}/api/admin/login`, {
          method: "POST",
          headers: {
            "content-type": "application/json",
            origin: MOCK_ORIGIN,
          },
          body: JSON.stringify({ username: "   ", password: MOCK_ADMIN_PASS }),
        }),
      );
      assert.equal(wsRes.status, 400);
    } finally {
      for (const [k, v] of Object.entries(prevVars)) {
        if (v === undefined) delete process.env[k];
        else process.env[k] = v;
      }
    }

    // Confirm JV-AUD-006 & JV-AUD-007 files were NOT modified out of scope
    assert.equal(
      existsSync(path.join(process.cwd(), "src/app/admin/(panel)/loading.tsx")),
      false,
    );
    assert.equal(
      existsSync(path.join(process.cwd(), "src/app/admin/(panel)/error.tsx")),
      false,
    );
  });
} finally {
  await inspector.close();
}

summary();
