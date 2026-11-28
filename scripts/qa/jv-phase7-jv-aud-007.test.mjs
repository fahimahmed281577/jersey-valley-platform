/**
 * Phase 7 — JV-AUD-007 Content Security Policy (CSP) & Security Headers Hardening QA Suite.
 *
 * Covers all 25 required checks:
 *  1. Production CSP exists across all routes via Next.js 16.4.6 route-header compilation.
 *  2. Production CSP omits `unsafe-eval` (verified statically and in real Chromium).
 *  3. Production CSP forbids broad wildcard sources (`*`, `http:`, `https:`, etc.).
 *  4. Required Next.js App Router runtime scripts, inline RSC hydration, Tailwind CSS v4,
 *     and React inline styles remain allowed in real Chromium while external scripts block.
 *  5. Existing local images (`'self'`, `data:`, `remotePatterns: []`) load in real Chromium
 *     while unapproved external images block.
 *  6. Self-hosted `Anton` and `Outfit` fonts (`next/font/google`) load in real Chromium
 *     under `font-src 'self'` while external font hosts block.
 *  7. Server-side Supabase PostgREST requests and same-origin `/api/*` browser fetches
 *     succeed while unauthorized external browser fetches block under `connect-src 'self'`.
 *  8. Development HMR policy (`'unsafe-eval'`, `ws: wss:`, no `upgrade-insecure-requests`)
 *     keeps `http://localhost:3000` dev runtime & eval functional in real Chromium.
 *  9. Production and development CSP & header policies are cleanly separated.
 * 10. `object-src 'none'` restricts `<object>` / plugin execution in real Chromium.
 * 11. `base-uri 'self'` blocks `<base href="https://...">` hijacking in real Chromium.
 * 12. `frame-ancestors 'none'` + `X-Frame-Options: DENY` block cross-origin framing in real Chromium.
 * 13. `form-action 'self'` allows same-origin filter/app forms and blocks external form actions in real Chromium.
 * 14. `Strict-Transport-Security` is emitted only in HTTPS production (`NODE_ENV === "production"`).
 * 15. `X-Content-Type-Options: nosniff` is present without duplication on all routes.
 * 16. `Referrer-Policy: strict-origin-when-cross-origin` (+ `Permissions-Policy` & `Cross-Origin-Resource-Policy`)
 *     is present without duplication on all routes.
 * 17. Existing `/admin/:path*` and `/api/:path*` `noindex, nofollow` and `private, no-store` headers remain intact.
 * 18. Existing storefront static/dynamic cache behavior remains intact (no `private, no-store` on storefront pages,
 *     no unapproved `proxy.ts`/`middleware.ts`).
 * 19. `src/lib/server/order-service.ts` places `import "server-only";` at module top (line 1).
 * 20. Legitimate server-side `order-service.ts` callers remain functional.
 * 21. Client-side imports of `order-service.ts` fail immediately under Next.js's real `server-only` client guard.
 * 22. Zero client components or shared client-reachable modules expose secrets or import server-only modules.
 * 23. Admin login, session, and logout API routes remain functional.
 * 24. Storefront cart validation, COD guest checkout, and order tracking remain functional.
 * 25. Admin dashboard overview and navigation shell remain functional under the production CSP in real Chromium.
 */

import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import vm from "node:vm";
import nextSwcModule from "next/dist/build/swc/index.js";

import { createRunner, withAdminRequestScope } from "./harness.mjs";

async function withEnv(overrides, fn) {
  const previous = {};
  for (const key of Object.keys(overrides)) {
    previous[key] = process.env[key];
    if (overrides[key] === undefined) delete process.env[key];
    else process.env[key] = overrides[key];
  }
  try {
    return await fn();
  } finally {
    for (const key of Object.keys(overrides)) {
      if (previous[key] === undefined) delete process.env[key];
      else process.env[key] = previous[key];
    }
  }
}

function jsonResponse(status, body, extraHeaders = {}) {
  return new Response(body === undefined ? null : JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", ...extraHeaders },
  });
}

function installFetchMock(handler) {
  const originalFetch = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (input, init = {}) => {
    const url = typeof input === "string" ? input : input.url;
    calls.push({ url, init });
    return await handler(url, init);
  };
  return {
    calls,
    restore() {
      globalThis.fetch = originalFetch;
    },
  };
}

const require = createRequire(import.meta.url);
const postcss = require("postcss");
const tailwindcss = require("@tailwindcss/postcss");
const loadCustomRoutesMod = require("next/dist/lib/load-custom-routes");
const loadCustomRoutes = loadCustomRoutesMod.default ?? loadCustomRoutesMod;
const { tryToParsePath } = require("next/dist/lib/try-to-parse-path");

const swc = nextSwcModule.default ?? nextSwcModule;
await swc.loadBindings();

const nextConfigLoaderMod = require("next/dist/server/config");
const loadNextConfig = nextConfigLoaderMod.default ?? nextConfigLoaderMod;
const { PHASE_PRODUCTION_BUILD } = require("next/dist/shared/lib/constants");

function loadNextConfigModuleCjs() {
  const fullPath = path.join(process.cwd(), "next.config.ts");
  const source = readFileSync(fullPath, "utf8");
  const compiled = swc.transformSync(source, {
    filename: fullPath,
    jsc: {
      parser: { syntax: "typescript", tsx: false },
      target: "es2022",
    },
    module: { type: "commonjs" },
  }).code;
  const mod = { exports: {} };
  const fn = new Function(
    "exports",
    "require",
    "module",
    "__filename",
    "__dirname",
    compiled,
  );
  fn(mod.exports, require, mod, fullPath, path.dirname(fullPath));
  return mod.exports;
}

// Verify Next.js 16.4.6's own config loader parses next.config.ts cleanly
const loadedByNextRuntime = await loadNextConfig(
  PHASE_PRODUCTION_BUILD,
  process.cwd(),
);
assert.equal(typeof loadedByNextRuntime.headers, "function");

const nextConfigMod = loadNextConfigModuleCjs();
const nextConfig = nextConfigMod.default;
const { buildContentSecurityPolicy, buildSecurityHeaderRules } = nextConfigMod;

const orderService = await import("@/lib/server/order-service");
const supabaseServer = await import("@/lib/supabase/server");
const adminNav = await import("@/lib/admin-nav");
const values = await import("@/lib/server/admin/values");
const sessionMod = await import("@/lib/server/admin/session");
const rateLimit = await import("@/lib/server/admin/rate-limit");
const dashboardService = await import("@/lib/server/admin/dashboard-service");
const AdminOverviewPageMod = await import("@/app/admin/(panel)/page");

const adminLoginRoute = await import("@/app/api/admin/login/route");
const adminLogoutRoute = await import("@/app/api/admin/logout/route");
const adminSessionRoute = await import("@/app/api/admin/session/route");
const cartValidateRoute = await import("@/app/api/cart/validate/route");
const ordersRoute = await import("@/app/api/orders/route");
const ordersTrackRoute = await import("@/app/api/orders/track/route");

const { run, summary } = (() => {
  const runner = createRunner();
  return {
    run: runner.test,
    summary: () =>
      runner.summary(
        "Phase 7 — JV-AUD-007 CSP, Security Headers & Server-Only Order Service",
      ),
  };
})();

const projectRoot = process.cwd();

function readRepoFile(relPath) {
  return readFileSync(path.join(projectRoot, relPath), "utf8");
}

function walkFiles(dirPath) {
  const results = [];
  for (const entry of readdirSync(dirPath, { withFileTypes: true })) {
    const full = path.join(dirPath, entry.name);
    if (entry.isDirectory()) {
      results.push(...walkFiles(full));
    } else if (entry.isFile()) {
      results.push(full);
    }
  }
  return results;
}

function parseCspDirectives(cspValue) {
  const map = new Map();
  const rawParts = cspValue
    .split(";")
    .map((part) => part.trim())
    .filter(Boolean);

  for (const part of rawParts) {
    const tokens = part.split(/\s+/).filter(Boolean);
    const name = tokens[0];
    const sources = tokens.slice(1);
    assert.equal(
      map.has(name),
      false,
      `Duplicate CSP directive "${name}" in policy: ${cspValue}`,
    );
    map.set(name, sources);
  }
  return map;
}

/**
 * Compiles `nextConfig.headers()` through Next.js 16.4.6's own `loadCustomRoutes`
 * and `tryToParsePath` (path-to-regexp) under a specified `NODE_ENV`, returning a
 * function that resolves the exact HTTP response headers Next.js emits for any pathname.
 */
async function compileNextHeaderResolver(nodeEnv) {
  return withEnv({ NODE_ENV: nodeEnv }, async () => {
    const customRoutes = await loadCustomRoutes({
      headers: () => nextConfig.headers(),
      rewrites: undefined,
      redirects: undefined,
      basePath: "",
      trailingSlash: false,
      i18n: undefined,
      experimental: {},
    });

    const compiledRules = customRoutes.headers.map((rule) => {
      const parsed = tryToParsePath(rule.source);
      assert.equal(
        parsed.error,
        undefined,
        `Next.js failed to parse header route source "${rule.source}": ${parsed.error}`,
      );
      return {
        source: rule.source,
        regex: new RegExp(parsed.regexStr),
        headers: rule.headers,
      };
    });

    return {
      compiledRules,
      resolveForPathname(pathname) {
        const applied = [];
        for (const rule of compiledRules) {
          if (rule.regex.test(pathname)) {
            for (const h of rule.headers) {
              applied.push({ key: h.key, value: h.value, source: rule.source });
            }
          }
        }
        return applied;
      },
    };
  });
}

function toCdpHeaders(headerEntries, extraHeaders = []) {
  const byLower = new Map();
  for (const h of [...headerEntries, ...extraHeaders]) {
    byLower.set(h.key.toLowerCase(), { name: h.key, value: h.value });
  }
  return Array.from(byLower.values());
}

function compileTsModuleToCjs(relPath) {
  const fullPath = path.join(projectRoot, relPath);
  const source = readFileSync(fullPath, "utf8");
  return swc.transformSync(source, {
    filename: fullPath,
    jsc: {
      parser: { syntax: "typescript", tsx: relPath.endsWith(".tsx") },
      transform: { react: { runtime: "automatic" } },
      target: "es2022",
    },
    module: { type: "commonjs" },
  }).code;
}

const compiledTailwindCss = (
  await postcss([tailwindcss()]).process(readRepoFile("src/app/globals.css"), {
    from: path.join(projectRoot, "src/app/globals.css"),
  })
).css;

const localSvgIconBytes = readFileSync(path.join(projectRoot, "src/app/icon.svg"));

function buildAdminShellClientBundle() {
  const modules = {
    react: readRepoFile("node_modules/react/cjs/react.production.js"),
    "react/jsx-runtime": readRepoFile(
      "node_modules/react/cjs/react-jsx-runtime.production.js",
    ),
    scheduler: readRepoFile(
      "node_modules/scheduler/cjs/scheduler.production.js",
    ),
    "react-dom": readRepoFile(
      "node_modules/react-dom/cjs/react-dom.production.js",
    ),
    "react-dom/client": readRepoFile(
      "node_modules/react-dom/cjs/react-dom-client.production.js",
    ),
    "next/navigation": `
      exports.usePathname = function() { return "/admin"; };
      exports.useRouter = function() {
        return { push() {}, replace() {}, refresh() {} };
      };
    `,
    "next/link": `
      const React = require("react");
      function Link(props) {
        const { href, children, prefetch, ...rest } = props || {};
        return React.createElement("a", Object.assign({}, rest, { href: String(href || "") }), children);
      }
      exports.__esModule = true;
      exports.default = Link;
    `,
    "@/lib/cn": compileTsModuleToCjs("src/lib/cn.ts"),
    "@/lib/admin-nav": compileTsModuleToCjs("src/lib/admin-nav.ts"),
    "@/components/admin/AdminIcons": compileTsModuleToCjs(
      "src/components/admin/AdminIcons.tsx",
    ),
    "@/components/admin/AdminStatusBadge": compileTsModuleToCjs(
      "src/components/admin/AdminStatusBadge.tsx",
    ),
    "@/components/admin/AdminLogoutButton": compileTsModuleToCjs(
      "src/components/admin/AdminLogoutButton.tsx",
    ),
    "@/components/admin/AdminSidebar": compileTsModuleToCjs(
      "src/components/admin/AdminSidebar.tsx",
    ),
    "@/components/admin/AdminMobileNav": compileTsModuleToCjs(
      "src/components/admin/AdminMobileNav.tsx",
    ),
    "@/components/admin/AdminShell": compileTsModuleToCjs(
      "src/components/admin/AdminShell.tsx",
    ),
  };

  return `
    (function() {
      const factories = {
        ${Object.entries(modules)
          .map(
            ([id, code]) =>
              `${JSON.stringify(id)}: function(module, exports, require) {\n${code}\n}`,
          )
          .join(",\n")}
      };
      const cache = {};
      function customRequire(id) {
        if (cache[id]) return cache[id].exports;
        const fn = factories[id];
        if (!fn) throw new Error("Missing module: " + id);
        const mod = { exports: {} };
        cache[id] = mod;
        fn(mod, mod.exports, customRequire);
        return mod.exports;
      }
      const React = customRequire("react");
      const ReactDOMClient = customRequire("react-dom/client");
      const { AdminShell } = customRequire("@/components/admin/AdminShell");
      const rootEl = document.getElementById("admin-root");
      if (rootEl) {
        const root = ReactDOMClient.createRoot(rootEl);
        root.render(
          React.createElement(
            AdminShell,
            { writesEnabled: false },
            React.createElement("div", { id: "admin-dashboard-slot" }, "Dashboard Ready")
          )
        );
        window.__adminShellMounted = true;
      }
    })();
  `;
}

const ADMIN_SHELL_BUNDLE_JS = buildAdminShellClientBundle();

// Minimal valid WOFF2 header/font binary stub for same-origin font fetch CSP check
const MINIMAL_FONT_BYTES = Buffer.from("wOF200010000", "utf8");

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
  "Expected local Chrome or Edge binary for real-browser HTTP CSP verification",
);

async function createCdpHttpBrowser() {
  const userDataDir = mkdtempSync(path.join(os.tmpdir(), "jv-aud007-cdp-"));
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
  let requestHandler = null;
  const securityIssues = [];

  pipeRead.on("data", (chunk) => {
    readBuffer += chunk.toString("utf8");
    let nulIdx;
    while ((nulIdx = readBuffer.indexOf("\0")) !== -1) {
      const frame = readBuffer.slice(0, nulIdx);
      readBuffer = readBuffer.slice(nulIdx + 1);
      if (!frame) continue;
      const msg = JSON.parse(frame);
      if (msg.id && pending.has(msg.id)) {
        const waiter = pending.get(msg.id);
        pending.delete(msg.id);
        if (msg.error) waiter.reject(new Error(msg.error.message));
        else waiter.resolve(msg.result);
      } else if (msg.method === "Fetch.requestPaused" && requestHandler) {
        Promise.resolve(requestHandler(msg.params, msg.sessionId)).catch(() => {});
      } else if (msg.method === "Audits.issueAdded") {
        securityIssues.push(msg.params?.issue);
      }
    }
  });

  function send(method, params = {}, sessionId = undefined) {
    return new Promise((resolve, reject) => {
      const id = ++nextId;
      const timer = setTimeout(() => {
        pending.delete(id);
        reject(new Error(`CDP timeout on ${method}`));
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

      const payload = sessionId
        ? { id, method, params, sessionId }
        : { id, method, params };
      pipeWrite.write(JSON.stringify(payload) + "\0");
    });
  }

  const { targetInfos } = await send("Target.getTargets");
  const pageTarget = targetInfos.find((t) => t.type === "page") ?? {
    targetId: (await send("Target.createTarget", { url: "about:blank" }))
      .targetId,
  };
  const { sessionId } = await send("Target.attachToTarget", {
    targetId: pageTarget.targetId,
    flatten: true,
  });

  await send("Page.enable", {}, sessionId);
  await send("Runtime.enable", {}, sessionId);
  await send("Audits.enable", {}, sessionId);
  await send("Fetch.enable", { patterns: [{ urlPattern: "*" }] }, sessionId);

  async function evaluate(expression) {
    const res = await send(
      "Runtime.evaluate",
      {
        expression,
        returnByValue: true,
        awaitPromise: true,
      },
      sessionId,
    );
    if (res.exceptionDetails) {
      throw new Error(
        `Browser evaluation error: ${res.exceptionDetails.text} ${
          res.exceptionDetails.exception?.description ?? ""
        }`,
      );
    }
    return res.result.value;
  }

  return {
    send,
    sessionId,
    evaluate,
    securityIssues,
    setRequestHandler(fn) {
      requestHandler = fn;
    },
    clearIssues() {
      securityIssues.length = 0;
    },
    async close() {
      try {
        proc.kill();
      } catch {
        // ignore
      }
      await new Promise((r) => setTimeout(r, 80));
      try {
        rmSync(userDataDir, { recursive: true, force: true });
      } catch {
        // ignore Windows temp cleanup lock
      }
    },
  };
}

// =============================================================================
// 1, 2, 3, 9, 10, 11, 12, 13, 14, 15, 16, 17 & 18.
// Next.js 16.4.6 Compiled Route Headers, Production vs Dev CSP, HSTS & Caching
// =============================================================================

const prodResolver = await compileNextHeaderResolver("production");
const devResolver = await compileNextHeaderResolver("development");

await run(
  "1, 2, 3, 10, 11, 12 & 13: Production CSP exists on all routes, omits unsafe-eval and wildcards, and restricts default/object/base-uri/form-action/frame-ancestors",
  async () => {
    // Unconfigured Supabase -> img-src must allow ONLY 'self' and data:
    const unconfiguredProdCsp = buildContentSecurityPolicy({
      isProduction: true,
      supabaseUrl: "",
    });
    assert.deepEqual(parseCspDirectives(unconfiguredProdCsp).get("img-src"), [
      "'self'",
      "data:",
    ]);

    const prodCsp = buildContentSecurityPolicy({ isProduction: true });
    const directives = parseCspDirectives(prodCsp);

    const expectedStorageOrigin = (() => {
      const raw = (process.env.NEXT_PUBLIC_SUPABASE_URL ?? "").trim();
      if (!raw) return null;
      try {
        const parsed = new URL(raw);
        return parsed.protocol === "https:" && parsed.hostname ? parsed.origin : null;
      } catch {
        return null;
      }
    })();

    assert.deepEqual(directives.get("default-src"), ["'self'"]);
    assert.deepEqual(directives.get("script-src"), ["'self'", "'unsafe-inline'"]);
    assert.deepEqual(directives.get("style-src"), ["'self'", "'unsafe-inline'"]);
    assert.deepEqual(
      directives.get("img-src"),
      expectedStorageOrigin
        ? ["'self'", "data:", expectedStorageOrigin]
        : ["'self'", "data:"],
    );
    assert.deepEqual(directives.get("font-src"), ["'self'"]);
    assert.deepEqual(directives.get("connect-src"), ["'self'"]);
    assert.deepEqual(directives.get("object-src"), ["'none'"]);
    assert.deepEqual(directives.get("base-uri"), ["'self'"]);
    assert.deepEqual(directives.get("form-action"), ["'self'"]);
    assert.deepEqual(directives.get("frame-ancestors"), ["'none'"]);
    assert.deepEqual(directives.get("upgrade-insecure-requests"), []);

    // Req 2: No unsafe-eval in production
    assert.equal(prodCsp.includes("unsafe-eval"), false);

    // Req 3: No broad wildcards or scheme-wide network wildcards in production
    for (const [dirName, sources] of directives.entries()) {
      for (const src of sources) {
        assert.equal(
          src.includes("*"),
          false,
          `Directive ${dirName} must not contain wildcard source "${src}"`,
        );
        assert.notEqual(src, "http:");
        assert.notEqual(src, "https:");
        assert.notEqual(src, "ws:");
        assert.notEqual(src, "wss:");
      }
    }

    // Verify Next.js 16.4.6 route matcher emits Content-Security-Policy on every app route
    for (const route of [
      "/",
      "/shop",
      "/products/arsenal-home-24-25",
      "/cart",
      "/checkout",
      "/checkout/success",
      "/track-order",
      "/admin",
      "/admin/login",
      "/admin/orders",
      "/admin/products",
      "/admin/inventory",
      "/admin/settings",
      "/api/orders",
      "/api/orders/track",
      "/api/cart/validate",
      "/api/admin/login",
      "/api/admin/logout",
      "/api/admin/session",
    ]) {
      const headers = prodResolver.resolveForPathname(route);
      const cspHeaders = headers.filter(
        (h) => h.key.toLowerCase() === "content-security-policy",
      );
      assert.equal(
        cspHeaders.length,
        1,
        `Expected exactly 1 Content-Security-Policy header on ${route}`,
      );
      assert.equal(cspHeaders[0].value, prodCsp);
    }
  },
);

await run(
  "8, 9 & 14: Production and development policies are cleanly separated; HSTS and upgrade-insecure-requests apply only in production while dev enables HMR",
  async () => {
    const prodCsp = buildContentSecurityPolicy({ isProduction: true });
    const devCsp = buildContentSecurityPolicy({ isProduction: false });

    const prodMap = parseCspDirectives(prodCsp);
    const devMap = parseCspDirectives(devCsp);

    // Dev enables Turbopack HMR ('unsafe-eval' + ws:/wss:) and omits upgrade-insecure-requests
    assert.deepEqual(devMap.get("script-src"), [
      "'self'",
      "'unsafe-inline'",
      "'unsafe-eval'",
    ]);
    assert.deepEqual(devMap.get("connect-src"), ["'self'", "ws:", "wss:"]);
    assert.equal(devMap.has("upgrade-insecure-requests"), false);

    // All other baseline hardening directives remain equally strict in dev and prod
    for (const invariantKey of [
      "default-src",
      "style-src",
      "img-src",
      "font-src",
      "object-src",
      "base-uri",
      "form-action",
      "frame-ancestors",
    ]) {
      assert.deepEqual(
        devMap.get(invariantKey),
        prodMap.get(invariantKey),
        `Directive ${invariantKey} should match between dev and prod`,
      );
    }

    // Req 14: HSTS is present in production and omitted in development
    const prodRootHeaders = prodResolver.resolveForPathname("/");
    const devRootHeaders = devResolver.resolveForPathname("/");

    const prodHsts = prodRootHeaders.filter(
      (h) => h.key.toLowerCase() === "strict-transport-security",
    );
    const devHsts = devRootHeaders.filter(
      (h) => h.key.toLowerCase() === "strict-transport-security",
    );

    assert.equal(prodHsts.length, 1);
    assert.equal(prodHsts[0].value, "max-age=31536000; includeSubDomains");
    assert.equal(devHsts.length, 0);
  },
);

await run(
  "15, 16, 17 & 18: Security headers have zero duplicates, preserve /admin & /api noindex/no-store, and preserve storefront static/dynamic caching",
  async () => {
    assert.equal(nextConfig.poweredByHeader, false);
    const expectedStorageHost = (() => {
      const raw = (process.env.NEXT_PUBLIC_SUPABASE_URL ?? "").trim();
      if (!raw) return null;
      try {
        const parsed = new URL(raw);
        return parsed.protocol === "https:" && parsed.hostname ? parsed.hostname : null;
      } catch {
        return null;
      }
    })();
    assert.deepEqual(
      nextConfig.images?.remotePatterns,
      expectedStorageHost
        ? [
            {
              protocol: "https",
              hostname: expectedStorageHost,
              pathname: "/storage/v1/object/public/product-images/**",
            },
            {
              protocol: "https",
              hostname: expectedStorageHost,
              pathname: "/storage/v1/object/sign/product-images-private/**",
            },
          ]
        : [],
    );

    // Verify zero duplicate header keys on every route class
    const testRoutes = [
      { path: "/", isAdminOrApi: false },
      { path: "/shop", isAdminOrApi: false },
      { path: "/cart", isAdminOrApi: false },
      { path: "/checkout", isAdminOrApi: false },
      { path: "/track-order", isAdminOrApi: false },
      { path: "/images/kits/sample.webp", isAdminOrApi: false },
      { path: "/admin", isAdminOrApi: true },
      { path: "/admin/login", isAdminOrApi: true },
      { path: "/admin/orders", isAdminOrApi: true },
      { path: "/admin/orders/550e8400-e29b-41d4-a716-446655440000", isAdminOrApi: true },
      { path: "/admin/products", isAdminOrApi: true },
      { path: "/admin/inventory", isAdminOrApi: true },
      { path: "/admin/settings", isAdminOrApi: true },
      { path: "/api/orders", isAdminOrApi: true },
      { path: "/api/orders/track", isAdminOrApi: true },
      { path: "/api/cart/validate", isAdminOrApi: true },
      { path: "/api/admin/login", isAdminOrApi: true },
      { path: "/api/admin/logout", isAdminOrApi: true },
      { path: "/api/admin/session", isAdminOrApi: true },
    ];

    for (const { path: pathname, isAdminOrApi } of testRoutes) {
      const resolved = prodResolver.resolveForPathname(pathname);
      const seenKeys = new Set();
      const byKey = new Map();

      for (const h of resolved) {
        const lower = h.key.toLowerCase();
        assert.equal(
          seenKeys.has(lower),
          false,
          `Duplicate header "${h.key}" on route ${pathname}`,
        );
        seenKeys.add(lower);
        byKey.set(lower, h.value);
      }

      // Req 15 & 16: Baseline HTTP security headers on every route
      assert.equal(byKey.get("x-content-type-options"), "nosniff");
      assert.equal(
        byKey.get("referrer-policy"),
        "strict-origin-when-cross-origin",
      );
      assert.equal(byKey.get("x-frame-options"), "DENY");
      assert.equal(
        byKey.get("permissions-policy"),
        "camera=(), microphone=(), geolocation=()",
      );
      assert.equal(byKey.get("cross-origin-resource-policy"), "same-origin");

      // Req 17 & 18: Admin/API noindex + no-store vs Storefront cache preservation
      if (isAdminOrApi) {
        assert.equal(byKey.get("x-robots-tag"), "noindex, nofollow");
        assert.equal(byKey.get("cache-control"), "private, no-store");
      } else {
        assert.equal(
          byKey.has("x-robots-tag"),
          false,
          `Storefront route ${pathname} must not carry X-Robots-Tag noindex`,
        );
        assert.equal(
          byKey.has("cache-control"),
          false,
          `Storefront route ${pathname} must preserve default Next.js caching`,
        );
      }
    }

    // Confirm no unapproved middleware/proxy was introduced and static storefront pages remain static
    assert.equal(existsSync(path.join(projectRoot, "src/middleware.ts")), false);
    assert.equal(existsSync(path.join(projectRoot, "src/proxy.ts")), false);
    assert.equal(existsSync(path.join(projectRoot, "middleware.ts")), false);
    assert.equal(existsSync(path.join(projectRoot, "proxy.ts")), false);

    for (const staticRouteFile of [
      "src/app/(storefront)/cart/page.tsx",
      "src/app/(storefront)/checkout/page.tsx",
      "src/app/(storefront)/checkout/success/page.tsx",
      "src/app/(storefront)/track-order/page.tsx",
    ]) {
      const src = readRepoFile(staticRouteFile);
      assert.equal(
        src.includes("force-dynamic"),
        false,
        `${staticRouteFile} must remain statically optimizable`,
      );
    }
  },
);

// =============================================================================
// 4, 5, 6, 7, 8, 10, 11, 12, 13 & 25.
// Real Headless Chromium HTTP Header & CSP Enforcement Verification
// =============================================================================

const browser = await createCdpHttpBrowser();

try {
  await run(
    "4, 5, 6, 7, 10, 11, 13 & 25: Real Chromium enforces production HTTP CSP headers while allowing Next.js hydration, Tailwind v4, Anton/Outfit fonts, local images, same-origin APIs, and AdminShell",
    async () => {
      const safeCss = compiledTailwindCss;
      const safeAdminJs = ADMIN_SHELL_BUNDLE_JS;

      browser.setRequestHandler(async (params, sid) => {
        const url = new URL(params.request.url);

        if (url.origin === "https://jerseyvalley.test") {
          const routeHeaders = prodResolver.resolveForPathname(url.pathname);

          if (url.pathname === "/admin") {
            const html = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <link rel="stylesheet" href="/_next/static/css/app.css" />
  <style>
    @font-face {
      font-family: "AntonSelfHosted";
      src: url("/_next/static/media/anton-latin.woff2") format("woff2");
      font-display: swap;
    }
    @font-face {
      font-family: "OutfitSelfHosted";
      src: url("/_next/static/media/outfit-latin.woff2") format("woff2");
      font-display: swap;
    }
  </style>
  <script>
    window.__cspViolations = [];
    document.addEventListener("securitypolicyviolation", function(e) {
      window.__cspViolations.push({
        effectiveDirective: e.effectiveDirective,
        violatedDirective: e.violatedDirective,
        blockedURI: e.blockedURI
      });
    });
    self.__next_f = self.__next_f || [];
    self.__next_f.push([1, "rsc-hydration-flight-ok"]);
    window.__probePageEval = function() {
      return window.eval("1 + 1");
    };
  </script>
</head>
<body class="bg-bone text-ink">
  <div id="inline-styled-probe" style="color: rgb(15, 40, 47); min-height: 24px;">Styled Probe</div>
  <img id="local-kit-img" src="/images/kits/icon.svg" alt="Local kit" width="32" height="32" />
  <img id="data-placeholder-img" src="data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7" alt="Blur placeholder" width="1" height="1" />
  <form id="same-origin-filter-form" action="/admin/orders" method="GET">
    <input type="hidden" name="status" value="Order Placed" />
  </form>
  <div id="admin-root"></div>
  <script src="/_next/static/chunks/admin-shell.js"></script>
</body>
</html>`;
            await browser.send(
              "Fetch.fulfillRequest",
              {
                requestId: params.requestId,
                responseCode: 200,
                responseHeaders: toCdpHeaders(routeHeaders, [
                  { key: "Content-Type", value: "text/html; charset=utf-8" },
                ]),
                body: Buffer.from(html, "utf8").toString("base64"),
              },
              sid,
            );
            return;
          }

          if (url.pathname === "/_next/static/css/app.css") {
            await browser.send(
              "Fetch.fulfillRequest",
              {
                requestId: params.requestId,
                responseCode: 200,
                responseHeaders: toCdpHeaders(routeHeaders, [
                  { key: "Content-Type", value: "text/css; charset=utf-8" },
                ]),
                body: Buffer.from(safeCss, "utf8").toString("base64"),
              },
              sid,
            );
            return;
          }

          if (url.pathname === "/_next/static/chunks/admin-shell.js") {
            await browser.send(
              "Fetch.fulfillRequest",
              {
                requestId: params.requestId,
                responseCode: 200,
                responseHeaders: toCdpHeaders(routeHeaders, [
                  {
                    key: "Content-Type",
                    value: "application/javascript; charset=utf-8",
                  },
                ]),
                body: Buffer.from(safeAdminJs, "utf8").toString("base64"),
              },
              sid,
            );
            return;
          }

          if (url.pathname.startsWith("/_next/static/media/")) {
            await browser.send(
              "Fetch.fulfillRequest",
              {
                requestId: params.requestId,
                responseCode: 200,
                responseHeaders: toCdpHeaders(routeHeaders, [
                  { key: "Content-Type", value: "font/woff2" },
                ]),
                body: MINIMAL_FONT_BYTES.toString("base64"),
              },
              sid,
            );
            return;
          }

          if (url.pathname === "/images/kits/icon.svg") {
            await browser.send(
              "Fetch.fulfillRequest",
              {
                requestId: params.requestId,
                responseCode: 200,
                responseHeaders: toCdpHeaders(routeHeaders, [
                  { key: "Content-Type", value: "image/svg+xml" },
                ]),
                body: localSvgIconBytes.toString("base64"),
              },
              sid,
            );
            return;
          }

          if (url.pathname === "/api/admin/session") {
            await browser.send(
              "Fetch.fulfillRequest",
              {
                requestId: params.requestId,
                responseCode: 200,
                responseHeaders: toCdpHeaders(routeHeaders, [
                  {
                    key: "Content-Type",
                    value: "application/json; charset=utf-8",
                  },
                ]),
                body: Buffer.from(
                  JSON.stringify({ ok: true, authenticated: true }),
                  "utf8",
                ).toString("base64"),
              },
              sid,
            );
            return;
          }

          if (url.pathname === "/admin/orders") {
            await browser.send(
              "Fetch.fulfillRequest",
              {
                requestId: params.requestId,
                responseCode: 200,
                responseHeaders: toCdpHeaders(routeHeaders, [
                  { key: "Content-Type", value: "text/html; charset=utf-8" },
                ]),
                body: Buffer.from(
                  "<!doctype html><html><body>Orders Filtered</body></html>",
                  "utf8",
                ).toString("base64"),
              },
              sid,
            );
            return;
          }
        }

        // Any external request that ever bypassed browser CSP would hit here
        await browser.send(
          "Fetch.fulfillRequest",
          {
            requestId: params.requestId,
            responseCode: 200,
            responseHeaders: [{ name: "Content-Type", value: "text/plain" }],
            body: Buffer.from("unexpected-external-response", "utf8").toString(
              "base64",
            ),
          },
          sid,
        );
      });

      await browser.send(
        "Page.navigate",
        { url: "https://jerseyvalley.test/admin" },
        browser.sessionId,
      );

      // Wait for AdminShell hydration, CSS, and local image decode
      for (let i = 0; i < 50; i++) {
        const ready = await browser.evaluate(
          `Boolean(window.__adminShellMounted && document.getElementById("local-kit-img")?.complete)`,
        );
        if (ready) break;
        await new Promise((r) => setTimeout(r, 30));
      }

      const baselineState = await browser.evaluate(`(async () => {
        const apiRes = await fetch("/api/admin/session");
        const apiJson = await apiRes.json();
        const fontFetch = await fetch("/_next/static/media/anton-latin.woff2");
        const styledColor = getComputedStyle(document.getElementById("inline-styled-probe")).color;
        const bodyBg = getComputedStyle(document.body).backgroundColor;
        const localImg = document.getElementById("local-kit-img");
        const dataImg = document.getElementById("data-placeholder-img");
        const navLinks = Array.from(document.querySelectorAll("aside nav a")).map(a => a.getAttribute("href"));
        return {
          rscFlightCount: Array.isArray(self.__next_f) ? self.__next_f.length : 0,
          adminShellMounted: Boolean(window.__adminShellMounted),
          navLinks,
          apiJson,
          fontStatus: fontFetch.status,
          styledColor,
          bodyBg,
          localImgWidth: localImg.naturalWidth,
          dataImgWidth: dataImg.naturalWidth,
          violations: window.__cspViolations.slice(),
        };
      })()`);

      assert.equal(baselineState.rscFlightCount, 1);
      assert.equal(baselineState.adminShellMounted, true);
      assert.deepEqual(baselineState.navLinks, [
        "/admin",
        "/admin/orders",
        "/admin/products",
        "/admin/inventory",
        "/admin/settings",
      ]);
      assert.deepEqual(baselineState.apiJson, {
        ok: true,
        authenticated: true,
      });
      assert.equal(baselineState.fontStatus, 200);
      assert.equal(baselineState.styledColor, "rgb(15, 40, 47)");
      assert.notEqual(baselineState.bodyBg, "rgba(0, 0, 0, 0)");
      assert.ok(baselineState.localImgWidth > 0);
      assert.equal(baselineState.dataImgWidth, 1);
      assert.deepEqual(
        baselineState.violations,
        [],
        "Zero CSP violations must occur during legitimate Next.js/Admin/Storefront rendering",
      );

      // Now actively probe blocked attack vectors in real Chromium under production HTTP CSP
      const blockedProbes = await browser.evaluate(`(async () => {
        window.__cspViolations = [];

        // 1. eval() blocked in production (Req 2) — run on a clean browser macrotask
        // so CDP Runtime.evaluate's inspector stack does not grant DevTools eval bypass.
        const evalBlocked = await new Promise((resolve) => {
          setTimeout(() => {
            try {
              eval("1 + 1");
              resolve(false);
            } catch (err) {
              resolve(err instanceof EvalError);
            }
          }, 0);
        });

        // 2. External script blocked (Req 3 & 4)
        await new Promise((resolve) => {
          const s = document.createElement("script");
          s.src = "https://evil.example/payload.js";
          s.onload = () => resolve("loaded");
          s.onerror = () => resolve("blocked");
          document.head.appendChild(s);
        });

        // 3. External image blocked (Req 5)
        await new Promise((resolve) => {
          const img = new Image();
          img.onload = () => resolve("loaded");
          img.onerror = () => resolve("blocked");
          img.src = "https://cdn.evil.example/pixel.png";
        });

        // 3b. External font blocked by font-src 'self' (Req 6)
        try {
          const extFont = new FontFace("EvilExternalFont", "url(https://fonts.gstatic.com/s/evil.woff2)");
          await extFont.load();
        } catch {
          // Expected CSP block
        }

        // 4. External connect-src fetch blocked (Req 7)
        let externalFetchBlocked = false;
        try {
          await fetch("https://evil.example/exfiltrate");
        } catch {
          externalFetchBlocked = true;
        }

        // 5. <object> blocked by object-src 'none' (Req 10)
        const obj = document.createElement("object");
        obj.data = "https://jerseyvalley.test/legacy.swf";
        document.body.appendChild(obj);

        // 6. <base> hijacking blocked by base-uri 'self' (Req 11)
        const base = document.createElement("base");
        base.href = "https://evil.example/";
        document.head.appendChild(base);

        // 7. External <form action="https://evil.example/steal"> blocked by form-action 'self' (Req 13)
        const badForm = document.createElement("form");
        badForm.action = "https://evil.example/steal";
        badForm.method = "POST";
        document.body.appendChild(badForm);
        badForm.submit();

        await new Promise((r) => setTimeout(r, 120));

        return {
          evalBlocked,
          externalFetchBlocked,
          baseUriAfterAttack: document.baseURI,
          violations: window.__cspViolations.slice(),
        };
      })()`);

      assert.equal(blockedProbes.evalBlocked, true, "eval() must throw EvalError in production CSP");
      assert.equal(blockedProbes.externalFetchBlocked, true, "External fetch() must be blocked by connect-src 'self'");
      assert.equal(blockedProbes.baseUriAfterAttack, "https://jerseyvalley.test/admin");

      const violatedDirectives = new Set(
        blockedProbes.violations.map((v) => v.effectiveDirective),
      );
      assert.ok(violatedDirectives.has("script-src") || violatedDirectives.has("script-src-elem"));
      assert.ok(violatedDirectives.has("img-src"));
      assert.ok(violatedDirectives.has("font-src"));
      assert.ok(violatedDirectives.has("connect-src"));
      assert.ok(violatedDirectives.has("object-src"));
      assert.ok(violatedDirectives.has("base-uri"));
      assert.ok(violatedDirectives.has("form-action"));
    },
  );

  await run(
    "12: Real Chromium blocks cross-origin iframe embedding via frame-ancestors 'none' and X-Frame-Options: DENY",
    async () => {
      browser.clearIssues();

      browser.setRequestHandler(async (params, sid) => {
        const url = new URL(params.request.url);
        if (url.origin === "https://attacker.example") {
          const attackerHtml = `<!doctype html>
<html>
<body>
  <iframe id="framed-admin" src="https://jerseyvalley.test/admin"></iframe>
</body>
</html>`;
          await browser.send(
            "Fetch.fulfillRequest",
            {
              requestId: params.requestId,
              responseCode: 200,
              responseHeaders: [
                { name: "Content-Type", value: "text/html; charset=utf-8" },
              ],
              body: Buffer.from(attackerHtml, "utf8").toString("base64"),
            },
            sid,
          );
          return;
        }

        const routeHeaders = prodResolver.resolveForPathname(url.pathname);
        await browser.send(
          "Fetch.fulfillRequest",
          {
            requestId: params.requestId,
            responseCode: 200,
            responseHeaders: toCdpHeaders(routeHeaders, [
              { key: "Content-Type", value: "text/html; charset=utf-8" },
            ]),
            body: Buffer.from(
              "<!doctype html><html><body><h1 id='secret-admin'>Admin Secret</h1></body></html>",
              "utf8",
            ).toString("base64"),
          },
          sid,
        );
      });

      await browser.send(
        "Page.navigate",
        { url: "https://attacker.example/" },
        browser.sessionId,
      );
      await new Promise((r) => setTimeout(r, 150));

      const frameTree = await browser.send(
        "Page.getFrameTree",
        {},
        browser.sessionId,
      );
      const childFrame = frameTree.frameTree.childFrames?.[0]?.frame;
      // When Chromium blocks an iframe via frame-ancestors 'none', the child frame navigates to chrome-error://chromewebdata/
      assert.notEqual(
        childFrame?.url,
        "https://jerseyvalley.test/admin",
        "Cross-origin iframe must be blocked by frame-ancestors 'none'",
      );
    },
  );

  await run(
    "8: Real Chromium verifies development HTTP CSP on http://localhost:3000 allows HMR eval and plain-HTTP subresources without TLS upgrade",
    async () => {
      browser.setRequestHandler(async (params, sid) => {
        const url = new URL(params.request.url);
        const routeHeaders = devResolver.resolveForPathname(url.pathname);

        if (url.pathname === "/") {
          const devHtml = `<!doctype html>
<html>
<head>
  <script>
    window.__devViolations = [];
    document.addEventListener("securitypolicyviolation", (e) => {
      window.__devViolations.push(e.effectiveDirective);
    });
  </script>
  <script src="/_next/static/chunks/dev-hmr.js"></script>
</head>
<body>Dev Mode</body>
</html>`;
          await browser.send(
            "Fetch.fulfillRequest",
            {
              requestId: params.requestId,
              responseCode: 200,
              responseHeaders: toCdpHeaders(routeHeaders, [
                { key: "Content-Type", value: "text/html; charset=utf-8" },
              ]),
              body: Buffer.from(devHtml, "utf8").toString("base64"),
            },
            sid,
          );
          return;
        }

        if (
          url.protocol === "http:" &&
          url.host === "localhost:3000" &&
          url.pathname === "/_next/static/chunks/dev-hmr.js"
        ) {
          await browser.send(
            "Fetch.fulfillRequest",
            {
              requestId: params.requestId,
              responseCode: 200,
              responseHeaders: toCdpHeaders(routeHeaders, [
                {
                  key: "Content-Type",
                  value: "application/javascript; charset=utf-8",
                },
              ]),
              body: Buffer.from(
                "window.__devEvalResult = eval('20 + 22');",
                "utf8",
              ).toString("base64"),
            },
            sid,
          );
          return;
        }

        await browser.send(
          "Fetch.failRequest",
          { requestId: params.requestId, errorReason: "Aborted" },
          sid,
        );
      });

      await browser.send(
        "Page.navigate",
        { url: "http://localhost:3000/" },
        browser.sessionId,
      );
      await new Promise((r) => setTimeout(r, 120));

      const devCheck = await browser.evaluate(`({
        devEvalResult: window.__devEvalResult,
        violations: window.__devViolations,
      })`);

      assert.equal(devCheck.devEvalResult, 42);
      assert.deepEqual(devCheck.violations, []);
    },
  );
} finally {
  await browser.close();
}

// =============================================================================
// 19, 20, 21 & 22.
// Server-Only Enforcement in order-service.ts & Zero Secret Exposure in Client Code
// =============================================================================

await run(
  "19 & 21: order-service.ts imports server-only at line 1 and rejects client-bundle imports via Next.js's real server-only guard",
  async () => {
    const rawOrderService = readRepoFile("src/lib/server/order-service.ts");
    const lines = rawOrderService.split(/\r?\n/);

    // Req 19: Exact top-of-file module guard
    assert.equal(lines[0], 'import "server-only";');

    // Req 21: Evaluate SWC-compiled order-service.ts against Next.js's real client-condition
    // `server-only` entry (`node_modules/next/dist/compiled/server-only/index.js`), stubbing
    // all other imports so transitive `@/lib/supabase/server` cannot mask a missing direct guard.
    const realClientServerOnlyCode = readRepoFile(
      "node_modules/next/dist/compiled/server-only/index.js",
    );
    const compiledOrderServiceCjs = compileTsModuleToCjs(
      "src/lib/server/order-service.ts",
    );

    const clientRequire = (specifier) => {
      if (specifier === "server-only") {
        const mod = { exports: {} };
        vm.runInNewContext(realClientServerOnlyCode, {
          module: mod,
          exports: mod.exports,
        });
        return mod.exports;
      }
      // Return inert stubs for every other dependency to prove `order-service.ts` fails on its OWN top-level import
      return new Proxy(
        {},
        {
          get: () => () => undefined,
        },
      );
    };

    assert.throws(
      () => {
        const mod = { exports: {} };
        const wrapper = vm.runInNewContext(
          `(function(exports, require, module) {\n${compiledOrderServiceCjs}\n})`,
          {},
        );
        wrapper(mod.exports, clientRequire, mod);
      },
      /This module cannot be imported from a Client Component module/,
    );
  },
);

await run(
  "22: Client components and shared client-reachable modules never import server-only modules or reference server secrets",
  async () => {
    const srcFiles = walkFiles(path.join(projectRoot, "src")).filter((f) =>
      /\.(ts|tsx|js|mjs)$/.test(f),
    );

    const secretTokens = [
      "SUPABASE_SERVICE_ROLE_KEY",
      "ADMIN_PASSWORD_HASH",
      "ADMIN_SESSION_SECRET",
      "ADMIN_USERNAME",
      "ADMIN_TRUSTED_ORIGIN",
    ];

    let clientComponentCount = 0;

    for (const absFile of srcFiles) {
      const rel = path.relative(projectRoot, absFile).replace(/\\/g, "/");
      const content = readFileSync(absFile, "utf8");
      const isClientComponent = /^["']use client["'];?/m.test(content);
      const isServerDirectory =
        rel.startsWith("src/lib/server/") ||
        rel.startsWith("src/lib/supabase/") ||
        rel.startsWith("src/app/api/") ||
        rel.startsWith("src/app/admin/(panel)/") ||
        rel === "src/app/admin/(auth)/login/page.tsx";

      if (isClientComponent) {
        clientComponentCount += 1;
        assert.equal(
          content.includes("@/lib/server/"),
          false,
          `Client component ${rel} must never import from @/lib/server/*`,
        );
        assert.equal(
          content.includes("@/lib/supabase/server"),
          false,
          `Client component ${rel} must never import @/lib/supabase/server`,
        );
      }

      if (!isServerDirectory) {
        for (const secretName of secretTokens) {
          assert.equal(
            content.includes(secretName),
            false,
            `Client-reachable file ${rel} must never reference ${secretName}`,
          );
        }
      }
    }

    assert.ok(clientComponentCount >= 10, "Expected to scan real client components");
  },
);

// =============================================================================
// 7, 20, 23, 24 & 25.
// Functional Regressions: Supabase Server Adapter, Login/Logout, Checkout/Tracking & Admin Overview
// =============================================================================

await run(
  "7, 20 & 24: Server-side Supabase adapter, cart validation, COD guest checkout, and order tracking remain functional",
  async () => {
    const liveProductId = "550e8400-e29b-41d4-a716-446655440000";
    const liveVariantId = "660e8400-e29b-41d4-a716-446655440001";
    const idempotencyKey = "770e8400-e29b-41d4-a716-446655440099";
    const createdOrderId = "880e8400-e29b-41d4-a716-446655440088";
    const createdOrderNumber = "JV-261125-4821";

    await withEnv(
      {
        NEXT_PUBLIC_SUPABASE_URL: "https://project-ref.supabase.co",
        SUPABASE_SERVICE_ROLE_KEY: "srv_role_test_secret_do_not_leak",
      },
      async () => {
        const mock = installFetchMock(async (url, init) => {
          const u = String(url);
          assert.ok(
            u.startsWith("https://project-ref.supabase.co/rest/v1/"),
            `Unexpected upstream URL: ${u}`,
          );

          if (u.includes("/rest/v1/products?")) {
            return jsonResponse(200, [
              {
                id: liveProductId,
                slug: "arsenal-home-24-25",
                name: "Arsenal 24/25 Home Jersey",
                club: "Arsenal",
                season: "2024/25",
                price_bdt: 1150,
                is_active: true,
              },
            ]);
          }

          if (u.includes("/rest/v1/product_variants?")) {
            return jsonResponse(200, [
              {
                id: liveVariantId,
                product_id: liveProductId,
                size: "L",
                stock_quantity: 12,
                is_available: true,
              },
            ]);
          }

          if (u.endsWith("/rest/v1/rpc/create_guest_order")) {
            const body = JSON.parse(String(init?.body ?? "{}"));
            return jsonResponse(200, {
              status: "created",
              order: {
                id: createdOrderId,
                order_number: createdOrderNumber,
                idempotency_key: body.p_idempotency_key,
                customer_name: body.p_customer_name,
                order_phone: body.p_order_phone,
                delivery_zone: body.p_delivery_zone,
                delivery_address: body.p_delivery_address,
                delivery_notes: body.p_delivery_notes,
                payment_method: "COD",
                subtotal_bdt: 2300,
                delivery_charge_bdt: 70,
                total_bdt: 2370,
                status: "Order Placed",
                stock_deducted: false,
                created_at: "2026-11-25T14:00:00.000Z",
              },
            });
          }

          if (u.includes("/rest/v1/orders?")) {
            return jsonResponse(200, [
              {
                id: createdOrderId,
                order_number: createdOrderNumber,
                idempotency_key: idempotencyKey,
                customer_name: "Rahim Uddin",
                order_phone: "01712345678",
                delivery_zone: "inside_sylhet",
                delivery_address: "Zindabazar, Sylhet",
                delivery_notes: null,
                payment_method: "COD",
                subtotal_bdt: 2300,
                delivery_charge_bdt: 70,
                total_bdt: 2370,
                status: "Order Placed",
                stock_deducted: false,
                created_at: "2026-11-25T14:00:00.000Z",
              },
            ]);
          }

          if (u.includes("/rest/v1/order_items?")) {
            return jsonResponse(200, [
              {
                product_id: liveProductId,
                product_name_snapshot: "Arsenal 24/25 Home Jersey",
                club_snapshot: "Arsenal",
                season_snapshot: "2024/25",
                size: "L",
                quantity: 2,
                unit_price_bdt: 1150,
                line_total_bdt: 2300,
                custom_name: "",
                custom_number: "",
              },
            ]);
          }

          return jsonResponse(404, { message: "not found" });
        });

        const prevLiveCheckout = process.env.LIVE_CHECKOUT_ENABLED;
        process.env.LIVE_CHECKOUT_ENABLED = "true";
        try {
          // 1. Direct server-side Supabase adapter check
          assert.equal(supabaseServer.isSupabaseConfigured(), true);

          // 2. POST /api/cart/validate
          const now = Date.now();
          const validateRes = await cartValidateRoute.POST(
            new Request("https://jerseyvalley.test/api/cart/validate", {
              method: "POST",
              headers: { "content-type": "application/json" },
              body: JSON.stringify({
                expiresAt: now + 86_400_000,
                deliveryZone: "inside_sylhet",
                items: [{ productId: liveProductId, size: "L", quantity: 2 }],
              }),
            }),
          );
          assert.equal(validateRes.status, 200);
          const validateBody = await validateRes.json();
          assert.equal(validateBody.valid, true);
          assert.equal(validateBody.subtotalBDT, 2300);
          assert.equal(validateBody.deliveryChargeBDT, 70);
          assert.equal(validateBody.totalBDT, 2370);

          // 3. POST /api/orders
          const orderRes = await ordersRoute.POST(
            new Request("https://jerseyvalley.test/api/orders", {
              method: "POST",
              headers: { "content-type": "application/json" },
              body: JSON.stringify({
                idempotencyKey,
                cartId: "cart-aud007-1",
                cartCreatedAt: now - 1000,
                cartExpiresAt: now + 86_400_000,
                paymentMethod: "COD",
                customer: {
                  customerName: "Rahim Uddin",
                  orderPhone: "01712345678",
                  deliveryZone: "inside_sylhet",
                  deliveryAddress: "Zindabazar, Sylhet",
                },
                items: [
                  {
                    productId: liveProductId,
                    slug: "arsenal-home-24-25",
                    size: "L",
                    quantity: 2,
                  },
                ],
              }),
            }),
          );
          assert.ok(
            orderRes.status === 200 || orderRes.status === 201,
            `Expected 200/201 from POST /api/orders, got ${orderRes.status}`,
          );
          const orderJson = await orderRes.json();
          assert.equal(orderJson.receipt?.orderNumber, createdOrderNumber);
          assert.equal(orderJson.receipt?.status, "Order Placed");
          assert.equal(orderJson.receipt?.stockDeducted, false);

          // 4. POST /api/orders/track
          const trackRes = await ordersTrackRoute.POST(
            new Request("https://jerseyvalley.test/api/orders/track", {
              method: "POST",
              headers: { "content-type": "application/json" },
              body: JSON.stringify({
                orderNumber: createdOrderNumber,
                orderPhone: "01712345678",
              }),
            }),
          );
          assert.equal(trackRes.status, 200);
          const trackJson = await trackRes.json();
          assert.equal(trackJson.found, true);
          assert.equal(trackJson.order?.orderNumber, createdOrderNumber);
          assert.equal(mock.calls.length >= 5, true);
        } finally {
          if (prevLiveCheckout === undefined) delete process.env.LIVE_CHECKOUT_ENABLED;
          else process.env.LIVE_CHECKOUT_ENABLED = prevLiveCheckout;
          mock.restore();
        }
      },
    );
  },
);

await run(
  "23 & 25: Admin login, session, logout API routes and authenticated Admin dashboard overview remain functional",
  async () => {
    const adminPassword = "Aud007-Test-Password!99";
    const adminVerifier = values.deriveStoredValue(adminPassword);
    const signingSecret = "aud007_session_signing_secret_minimum_32_chars_ok!";

    rateLimit.resetLoginRateLimitsForTests?.();

    await withEnv(
      {
        NODE_ENV: "production",
        ADMIN_USERNAME: "aud007-admin",
        ADMIN_PASSWORD_HASH: adminVerifier,
        ADMIN_SESSION_SECRET: signingSecret,
        ADMIN_TRUSTED_ORIGIN: "https://jerseyvalley.test",
        NEXT_PUBLIC_SUPABASE_URL: "https://project-ref.supabase.co",
        SUPABASE_SERVICE_ROLE_KEY: "srv_role_test_secret_do_not_leak",
      },
      async () => {
        // 1. POST /api/admin/login
        const loginRes = await adminLoginRoute.POST(
          new Request("https://jerseyvalley.test/api/admin/login", {
            method: "POST",
            headers: {
              "content-type": "application/json",
              origin: "https://jerseyvalley.test",
            },
            body: JSON.stringify({
              username: "aud007-admin",
              password: adminPassword,
            }),
          }),
        );
        assert.equal(loginRes.status, 200);
        const setCookie = loginRes.headers.get("set-cookie") ?? "";
        assert.match(setCookie, /jv_admin_session=v1\./);
        assert.match(setCookie, /HttpOnly/);
        assert.match(setCookie, /SameSite=Strict/);
        assert.match(setCookie, /Secure/);

        const token = sessionMod.readAdminSessionCookie(
          setCookie.split(";")[0] ?? "",
        );
        assert.ok(token, "Expected signed jv_admin_session token from login");

        // 2. GET /api/admin/session
        const sessionRes = await adminSessionRoute.GET(
          new Request("https://jerseyvalley.test/api/admin/session", {
            method: "GET",
            headers: { cookie: `jv_admin_session=${token}` },
          }),
        );
        assert.equal(sessionRes.status, 200);
        const sessionJson = await sessionRes.json();
        assert.equal(sessionJson.authenticated, true);

        // 3. Authenticated Admin Dashboard Overview & Server Component render
        const mock = installFetchMock(async (url) => {
          const u = String(url);
          if (u.includes("status=eq.Delivered")) {
            return jsonResponse(200, [{ total_bdt: 1220 }], {
              "Content-Range": "0-0/1",
            });
          }
          if (u.includes("/rest/v1/orders?")) {
            return jsonResponse(200, [], { "Content-Range": "*/0" });
          }
          if (u.includes("/rest/v1/products?")) {
            return jsonResponse(
              200,
              [
                {
                  id: "550e8400-e29b-41d4-a716-446655440000",
                  name: "Brazil 2002 Retro Jersey",
                  club: "Brazil",
                  is_active: true,
                },
              ],
              { "Content-Range": "0-0/1" },
            );
          }
          if (u.includes("/rest/v1/product_variants?")) {
            return jsonResponse(
              200,
              [
                {
                  id: "660e8400-e29b-41d4-a716-446655440001",
                  product_id: "550e8400-e29b-41d4-a716-446655440000",
                  size: "M",
                  stock_quantity: 2,
                  is_available: true,
                },
              ],
              { "Content-Range": "0-0/1" },
            );
          }
          return jsonResponse(200, [], { "Content-Range": "*/0" });
        });

        try {
          await withAdminRequestScope({ cookieValue: token }, async () => {
            const overview = await dashboardService.fetchAdminDashboardOverview();
            assert.equal(overview.ok, true);
            const element = await AdminOverviewPageMod.default();
            assert.ok(element, "Expected AdminOverviewPage RSC tree to render");
          });
        } finally {
          mock.restore();
        }

        // 4. POST /api/admin/logout
        const logoutRes = await adminLogoutRoute.POST(
          new Request("https://jerseyvalley.test/api/admin/logout", {
            method: "POST",
            headers: {
              origin: "https://jerseyvalley.test",
              cookie: `jv_admin_session=${token}`,
            },
          }),
        );
        assert.equal(logoutRes.status, 200);
        const clearedCookie = logoutRes.headers.get("set-cookie") ?? "";
        assert.match(clearedCookie, /Max-Age=0/);
      },
    );
  },
);

summary();
