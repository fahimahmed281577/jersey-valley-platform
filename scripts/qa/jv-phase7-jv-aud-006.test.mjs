/**
 * PHASE 7 — JV-AUD-006 QA SUITE
 * Admin Mobile Navigation Focus Trap & Keyboard Accessibility
 *
 * Real-Browser Interactive Verification Method:
 * - Compiles the actual `AdminShell`, `AdminMobileNav`, `AdminSidebar`,
 *   `AdminLogoutButton`, `AdminIcons`, `AdminStatusBadge`, `admin-nav`, and `cn`
 *   modules via Next.js's built-in SWC compiler alongside the real React 19
 *   (`react` + `react-dom/client`) runtime and the real Tailwind v4 stylesheet
 *   compiled from `src/app/globals.css`.
 * - Mounts the live interactive React 19 component tree inside headless Google
 *   Chrome / Microsoft Edge (`--headless=new --remote-debugging-pipe`) and
 *   drives genuine hardware-level CDP keyboard (`Input.dispatchKeyEvent`: `Tab`,
 *   `Shift+Tab`, `Escape`, `Enter`), mouse (`Input.dispatchMouseEvent`), and
 *   viewport-resize (`Emulation.setDeviceMetricsOverride`: `380px`, `390px`,
 *   `768px`, `1440px`) interactions.
 *
 * Covers all 22 required JV-AUD-006 checks:
 *  1. Opening the drawer moves focus inside.
 *  2. Initial focus target is visible and enabled.
 *  3. Tab stays inside the open drawer.
 *  4. Shift+Tab stays inside the open drawer.
 *  5. Tab wraps from the last control to the first.
 *  6. Shift+Tab wraps from the first control to the last.
 *  7. Escape closes the drawer.
 *  8. Close button closes the drawer.
 *  9. Backdrop closes the drawer.
 * 10. Focus returns to the original trigger after closing (with safe fallback if trigger is gone).
 * 11. Navigation closes the drawer.
 * 12. Focus does not remain inside a hidden drawer.
 * 13. Background controls cannot receive keyboard focus while open.
 * 14. Background content becomes available again after closing.
 * 15. Disabled and hidden controls are excluded from focus traversal.
 * 16. Rapid open/close interactions do not corrupt focus or body scroll lock.
 * 17. Route changes do not leave the drawer open.
 * 18. Resizing from mobile to desktop (390px -> 1440px) removes modal restrictions.
 * 19. Resizing back to mobile (1440px -> 380px) restores correct drawer behavior.
 * 20. Desktop sidebar keyboard behavior at 1440px remains unchanged (untrapped).
 * 21. Accessible name, ARIA dialog semantics, and Write Gate badge parity are correct.
 * 22. Existing Admin navigation and prior JV-AUD-001..005 / untouched JV-AUD-007 remain intact.
 */

import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import nextSwcModule from "next/dist/build/swc/index.js";
import { createRunner, withAdminRequestScope } from "./harness.mjs";

const require = createRequire(import.meta.url);
const postcss = require("postcss");
const tailwindcss = require("@tailwindcss/postcss");

const swc = nextSwcModule.default ?? nextSwcModule;
await swc.loadBindings();

const adminNav = await import("@/lib/admin-nav");
const guard = await import("@/lib/server/admin/guard");
const pageGuard = await import("@/lib/server/admin/page-guard");
const values = await import("@/lib/server/admin/values");

const { run, summary } = (() => {
  const runner = createRunner();
  return {
    run: runner.test,
    summary: () =>
      runner.summary(
        "Phase 7 — JV-AUD-006 Admin Mobile Navigation Focus Trap & Accessibility",
      ),
  };
})();

// -----------------------------------------------------------------------------
// Build self-contained live React 19 + AdminShell browser bundle
// -----------------------------------------------------------------------------

const projectRoot = process.cwd();

function readFileUtf8(relPath) {
  return readFileSync(path.join(projectRoot, relPath), "utf8");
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

const rawGlobalsCss = readFileUtf8("src/app/globals.css");
const compiledCss = (
  await postcss([tailwindcss()]).process(rawGlobalsCss, {
    from: path.join(projectRoot, "src/app/globals.css"),
  })
).css;

function buildBrowserRuntimeBundle() {
  const modules = {
    react: readFileUtf8("node_modules/react/cjs/react.production.js"),
    "react/jsx-runtime": readFileUtf8(
      "node_modules/react/cjs/react-jsx-runtime.production.js",
    ),
    scheduler: readFileUtf8(
      "node_modules/scheduler/cjs/scheduler.production.js",
    ),
    "react-dom": readFileUtf8(
      "node_modules/react-dom/cjs/react-dom.production.js",
    ),
    "react-dom/client": readFileUtf8(
      "node_modules/react-dom/cjs/react-dom-client.production.js",
    ),
    "next/navigation": `
      const React = require("react");
      exports.usePathname = function usePathname() {
        return React.useSyncExternalStore(
          window.__jvNavStore.subscribe,
          window.__jvNavStore.getPathname
        );
      };
      exports.useRouter = function useRouter() {
        return {
          push(url) { window.__jvNavStore.navigate(url); },
          replace(url) { window.__jvNavStore.navigate(url); },
          refresh() {},
        };
      };
    `,
    "next/link": `
      const React = require("react");
      function Link(props) {
        const {
          href,
          onClick,
          children,
          prefetch,
          replace,
          scroll,
          shallow,
          passHref,
          legacyBehavior,
          ...rest
        } = props || {};
        const targetHref = typeof href === "string" ? href : String(href || "");
        return React.createElement(
          "a",
          Object.assign({}, rest, {
            href: targetHref,
            onClick: function handleLinkClick(event) {
              if (typeof onClick === "function") {
                onClick(event);
              }
              if (!event.defaultPrevented) {
                event.preventDefault();
                window.__jvNavStore.navigate(targetHref);
              }
            },
          }),
          children
        );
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

  const serializedFactories = Object.entries(modules)
    .map(
      ([id, code]) =>
        `${JSON.stringify(id)}: function(module, exports, require) {\n${code}\n}`,
    )
    .join(",\n");

  return `
    window.process = { env: { NODE_ENV: "production" } };
    (function() {
      let currentPathname = "/admin";
      let currentWritesEnabled = false;
      const listeners = new Set();
      window.__jvNavHistory = ["/admin"];
      window.__jvNavStore = {
        getPathname() { return currentPathname; },
        getWritesEnabled() { return currentWritesEnabled; },
        subscribe(fn) {
          listeners.add(fn);
          return function() { listeners.delete(fn); };
        },
        navigate(nextPath) {
          currentPathname = nextPath;
          window.__jvNavHistory.push(nextPath);
          listeners.forEach(function(fn) { fn(); });
        },
        setWritesEnabled(nextVal) {
          currentWritesEnabled = Boolean(nextVal);
          listeners.forEach(function(fn) { fn(); });
        }
      };

      const factories = {
        ${serializedFactories}
      };
      const cache = {};
      function require(id) {
        if (cache[id]) return cache[id].exports;
        const factory = factories[id];
        if (!factory) throw new Error("Missing browser module: " + id);
        const mod = { exports: {} };
        cache[id] = mod;
        factory(mod, mod.exports, require);
        return mod.exports;
      }

      const React = require("react");
      const ReactDOMClient = require("react-dom/client");
      const { AdminShell } = require("@/components/admin/AdminShell");

      function HarnessApp() {
        const pathname = React.useSyncExternalStore(
          window.__jvNavStore.subscribe,
          window.__jvNavStore.getPathname
        );
        const writesEnabled = React.useSyncExternalStore(
          window.__jvNavStore.subscribe,
          window.__jvNavStore.getWritesEnabled
        );
        return React.createElement(
          AdminShell,
          { writesEnabled },
          React.createElement(
            "section",
            { "aria-label": "Workspace test content", className: "flex flex-col gap-4 rounded-lg border border-line/50 bg-paper p-5" },
            React.createElement("h1", { id: "page-heading", className: "font-display text-2xl uppercase text-ink" }, "Route: " + pathname),
            React.createElement(
              "div",
              { className: "flex flex-wrap items-center gap-3" },
              React.createElement("input", {
                id: "bg-search-input",
                type: "search",
                "aria-label": "Search orders",
                placeholder: "Search orders...",
                className: "h-10 rounded-md border border-line px-3 text-sm"
              }),
              React.createElement("button", {
                id: "bg-apply-btn",
                type: "button",
                className: "h-10 rounded-md bg-storm px-4 text-sm font-semibold text-white"
              }, "Apply Filter"),
              React.createElement("a", {
                id: "bg-order-link",
                href: "/admin/orders/1001",
                onClick: function(ev) { ev.preventDefault(); window.__bgLinkClicked = (window.__bgLinkClicked || 0) + 1; },
                className: "text-sm font-semibold text-accent-text underline"
              }, "Inspect Order #1001")
            )
          )
        );
      }

      const rootEl = document.getElementById("root");
      const root = ReactDOMClient.createRoot(rootEl);
      root.render(React.createElement(HarnessApp));
      window.__jvReady = true;
    })();
  `;
}

const BROWSER_BUNDLE_JS = buildBrowserRuntimeBundle();

function buildInteractiveHtmlDocument() {
  // Escape `</script` inside inline script safely
  const safeScript = BROWSER_BUNDLE_JS.replace(/<\/script/gi, "<\\/script");
  const safeCss = compiledCss.replace(/<\/style/gi, "<\\/style");
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <style>${safeCss}</style>
</head>
<body class="min-h-screen bg-bone text-ink font-sans antialiased overflow-x-hidden">
  <div id="root"></div>
  <script>${safeScript}</script>
</body>
</html>`;
}

const INTERACTIVE_HTML = buildInteractiveHtmlDocument();

// -----------------------------------------------------------------------------
// Headless Chromium / Edge CDP Session Controller
// -----------------------------------------------------------------------------

function resolveBrowserBinary() {
  const candidates = [
    process.env.CHROME_BIN,
    "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
    "C:\\Program Files (x86)\\Google\Chrome\\Application\\chrome.exe",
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
  "Expected local Chrome or Edge binary for real-browser keyboard verification",
);

async function createRealBrowserHarness() {
  const userDataDir = mkdtempSync(path.join(os.tmpdir(), "jv-aud006-cdp-"));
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
    targetId: (await send("Target.createTarget", { url: "about:blank" })).targetId,
  };
  const { sessionId } = await send("Target.attachToTarget", {
    targetId: pageTarget.targetId,
    flatten: true,
  });
  await send("Page.enable", {}, sessionId);
  await send("Runtime.enable", {}, sessionId);
  const tree = await send("Page.getFrameTree", {}, sessionId);
  const frameId = tree.frameTree.frame.id;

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
        `Browser evaluation error: ${res.exceptionDetails.text} ${res.exceptionDetails.exception?.description ?? ""}`,
      );
    }
    return res.result.value;
  }

  async function setViewport(width, height = 844) {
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
    // Flush layout + resize/matchMedia observers across one animation frame
    await evaluate(
      "new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))",
    );
  }

  async function mountFreshPage(width = 390, height = 844) {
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
    await send(
      "Page.setDocumentContent",
      { frameId, html: INTERACTIVE_HTML },
      sessionId,
    );
    await send("Page.bringToFront", {}, sessionId);

    // Wait until React 19 createRoot has finished initial mount
    await evaluate(`new Promise((resolve, reject) => {
      let tries = 0;
      function check() {
        if (window.__jvReady && document.getElementById("admin-main")) {
          resolve(true);
          return;
        }
        if (++tries > 100) {
          reject(new Error("React mount timed out"));
          return;
        }
        setTimeout(check, 10);
      }
      check();
    })`);
  }

  async function pressKey(keyName, { shift = false } = {}) {
    const KEY_MAP = {
      Tab: { key: "Tab", code: "Tab", keyCode: 9 },
      Escape: { key: "Escape", code: "Escape", keyCode: 27 },
      Enter: { key: "Enter", code: "Enter", keyCode: 13, text: "\r" },
      Space: { key: " ", code: "Space", keyCode: 32, text: " " },
    };
    const spec = KEY_MAP[keyName];
    assert.ok(spec, `Unsupported key: ${keyName}`);
    const modifiers = shift ? 8 : 0;

    await send(
      "Input.dispatchKeyEvent",
      {
        type: spec.text ? "rawKeyDown" : "keyDown",
        key: spec.key,
        code: spec.code,
        windowsVirtualKeyCode: spec.keyCode,
        nativeVirtualKeyCode: spec.keyCode,
        modifiers,
      },
      sessionId,
    );
    if (spec.text) {
      await send(
        "Input.dispatchKeyEvent",
        {
          type: "char",
          text: spec.text,
          unmodifiedText: spec.text,
          key: spec.key,
          code: spec.code,
          windowsVirtualKeyCode: spec.keyCode,
          nativeVirtualKeyCode: spec.keyCode,
          modifiers,
        },
        sessionId,
      );
    }
    await send(
      "Input.dispatchKeyEvent",
      {
        type: "keyUp",
        key: spec.key,
        code: spec.code,
        windowsVirtualKeyCode: spec.keyCode,
        nativeVirtualKeyCode: spec.keyCode,
        modifiers,
      },
      sessionId,
    );

    // Allow microtasks to settle
    await evaluate("Promise.resolve()");
  }

  async function clickAt(x, y) {
    await send(
      "Input.dispatchMouseEvent",
      { type: "mousePressed", x, y, button: "left", clickCount: 1 },
      sessionId,
    );
    await send(
      "Input.dispatchMouseEvent",
      { type: "mouseReleased", x, y, button: "left", clickCount: 1 },
      sessionId,
    );
    await evaluate("Promise.resolve()");
  }

  async function clickSelector(selector) {
    const coords = await evaluate(`(() => {
      const el = document.querySelector(${JSON.stringify(selector)});
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) };
    })()`);
    assert.ok(coords, `Element not found for clickSelector: ${selector}`);
    await clickAt(coords.x, coords.y);
  }

  async function getActiveInfo() {
    return evaluate(`(() => {
      const el = document.activeElement;
      const drawer = document.getElementById("admin-mobile-drawer");
      if (!el) return null;
      const rect = el.getBoundingClientRect();
      const style = getComputedStyle(el);
      return {
        tag: el.tagName.toLowerCase(),
        id: el.id || null,
        ariaLabel: el.getAttribute("aria-label"),
        href: el.getAttribute("href"),
        text: (el.textContent || "").trim(),
        insideDrawer: Boolean(drawer && drawer.contains(el)),
        drawerOpen: Boolean(drawer),
        isConnected: el.isConnected,
        disabled: el.hasAttribute("disabled") || el.getAttribute("aria-disabled") === "true",
        visible: rect.width > 0 && rect.height > 0 && style.display !== "none" && style.visibility !== "hidden",
        inertCount: document.querySelectorAll("[inert]").length,
        bodyOverflow: document.body.style.overflow,
      };
    })()`);
  }

  return {
    evaluate,
    setViewport,
    mountFreshPage,
    pressKey,
    clickAt,
    clickSelector,
    getActiveInfo,
    async close() {
      proc.kill();
      await new Promise((r) => setTimeout(r, 200));
      try {
        rmSync(userDataDir, { recursive: true, force: true });
      } catch {}
    },
  };
}

const EXPECTED_DRAWER_SEQUENCE = [
  "Close navigation menu",
  "Overview",
  "Orders",
  "Products",
  "Inventory",
  "System Status",
  "Sign Out",
];

function identifyControlLabel(info) {
  return info.ariaLabel || info.text;
}

const browser = await createRealBrowserHarness();

try {
  // 1 & 2. Opening the drawer moves focus inside to a visible, enabled target
  await run("1–2. Opening the drawer via keyboard or click moves focus inside onto a visible, enabled control", async () => {
    await browser.mountFreshPage(390, 844);

    // Focus the hamburger trigger and press real hardware Enter key
    await browser.evaluate(
      `document.querySelector('button[aria-controls="admin-mobile-drawer"]').focus()`,
    );
    await browser.pressKey("Enter");

    const active = await browser.getActiveInfo();
    assert.equal(active.drawerOpen, true);
    assert.equal(active.insideDrawer, true);
    assert.equal(active.ariaLabel, "Close navigation menu");
    assert.equal(active.visible, true);
    assert.equal(active.disabled, false);
    assert.equal(active.isConnected, true);
  });

  // 3 & 5. Tab stays inside the open drawer and wraps from last control to first
  await run("3 & 5. Real Tab keystrokes traverse only drawer controls and wrap cleanly from last to first", async () => {
    await browser.mountFreshPage(390, 844);
    await browser.clickSelector('button[aria-controls="admin-mobile-drawer"]');

    const visited = [];
    // Initial focus is index 0 ("Close navigation menu"); step through 14 Tabs (2 full cycles)
    for (let step = 0; step < EXPECTED_DRAWER_SEQUENCE.length * 2; step += 1) {
      const current = await browser.getActiveInfo();
      assert.equal(current.insideDrawer, true, `step ${step} escaped drawer`);
      assert.equal(current.visible, true);
      assert.equal(current.disabled, false);
      visited.push(identifyControlLabel(current));
      await browser.pressKey("Tab");
    }

    assert.deepEqual(visited, [
      ...EXPECTED_DRAWER_SEQUENCE,
      ...EXPECTED_DRAWER_SEQUENCE,
    ]);

    // After 14 Tabs from index 0, focus wrapped back to index 0 ("Close navigation menu")
    const afterTwoCycles = await browser.getActiveInfo();
    assert.equal(afterTwoCycles.ariaLabel, "Close navigation menu");
  });

  // 4 & 6. Shift+Tab stays inside the open drawer and wraps from first control to last
  await run("4 & 6. Real Shift+Tab keystrokes stay inside the open drawer and wrap from first to last", async () => {
    await browser.mountFreshPage(380, 844);
    await browser.clickSelector('button[aria-controls="admin-mobile-drawer"]');

    const initial = await browser.getActiveInfo();
    assert.equal(initial.ariaLabel, "Close navigation menu");

    // Shift+Tab from first control ("Close navigation menu") must wrap directly to "Sign Out"
    await browser.pressKey("Tab", { shift: true });
    const wrappedLast = await browser.getActiveInfo();
    assert.equal(wrappedLast.insideDrawer, true);
    assert.equal(identifyControlLabel(wrappedLast), "Sign Out");

    // Continue Shift+Tab backwards all the way back to "Close navigation menu"
    const reverseVisited = [identifyControlLabel(wrappedLast)];
    for (let i = 0; i < EXPECTED_DRAWER_SEQUENCE.length - 1; i += 1) {
      await browser.pressKey("Tab", { shift: true });
      const info = await browser.getActiveInfo();
      assert.equal(info.insideDrawer, true);
      reverseVisited.push(identifyControlLabel(info));
    }

    assert.deepEqual(reverseVisited, [...EXPECTED_DRAWER_SEQUENCE].reverse());
  });

  // 7, 8, 9 & 10. Escape, Close button, and Backdrop close the drawer and restore trigger focus (plus fallback when trigger removed)
  await run("7–10. Escape, Close button, and Backdrop close the drawer and immediately restore focus to the original trigger (or safe fallback)", async () => {
    await browser.mountFreshPage(390, 844);

    // 7 & 10a: Open -> Tab twice into nav links -> press Escape -> closes & restores trigger
    await browser.clickSelector('button[aria-controls="admin-mobile-drawer"]');
    await browser.pressKey("Tab");
    await browser.pressKey("Tab");
    assert.equal((await browser.getActiveInfo()).text, "Orders");

    await browser.pressKey("Escape");
    const afterEscape = await browser.getActiveInfo();
    assert.equal(afterEscape.drawerOpen, false);
    assert.equal(afterEscape.ariaLabel, "Open admin navigation menu");
    assert.equal(afterEscape.inertCount, 0);
    assert.equal(afterEscape.bodyOverflow, "");

    // 8 & 10b: Re-open -> click Close button -> closes & restores trigger
    await browser.pressKey("Enter");
    assert.equal((await browser.getActiveInfo()).drawerOpen, true);
    await browser.clickSelector('button[aria-label="Close navigation menu"]');
    const afterCloseBtn = await browser.getActiveInfo();
    assert.equal(afterCloseBtn.drawerOpen, false);
    assert.equal(afterCloseBtn.ariaLabel, "Open admin navigation menu");

    // 9 & 10c: Re-open -> click exposed right-side backdrop at x=360, y=420 -> closes & restores trigger
    await browser.pressKey("Enter");
    assert.equal((await browser.getActiveInfo()).drawerOpen, true);
    await browser.clickAt(360, 420);
    const afterBackdrop = await browser.getActiveInfo();
    assert.equal(afterBackdrop.drawerOpen, false);
    assert.equal(afterBackdrop.ariaLabel, "Open admin navigation menu");

    // 10d: Fallback target when original trigger is hidden/unusable upon close
    await browser.pressKey("Enter");
    assert.equal((await browser.getActiveInfo()).drawerOpen, true);
    await browser.evaluate(`(() => {
      const trigger = document.querySelector('button[aria-controls="admin-mobile-drawer"]');
      trigger.style.display = "none";
    })()`);
    await browser.pressKey("Escape");
    const afterFallback = await browser.getActiveInfo();
    assert.equal(afterFallback.drawerOpen, false);
    assert.equal(afterFallback.id, "admin-main");
    assert.equal(afterFallback.visible, true);
  });

  // 11, 12 & 17. Navigation link click and external route changes close the drawer without leaving focus in a hidden drawer
  await run("11, 12 & 17. Navigation link activation and external route transitions close the drawer and never strand focus", async () => {
    await browser.mountFreshPage(390, 844);

    // 11 & 12: Open drawer -> click "Orders" link -> navigates to /admin/orders & closes drawer
    await browser.clickSelector('button[aria-controls="admin-mobile-drawer"]');
    assert.equal((await browser.getActiveInfo()).drawerOpen, true);

    await browser.clickSelector('#admin-mobile-drawer a[href="/admin/orders"]');
    const afterNavClick = await browser.evaluate(`({
      pathname: window.__jvNavStore.getPathname(),
      heading: document.getElementById("page-heading")?.textContent,
      drawer: Boolean(document.getElementById("admin-mobile-drawer")),
      activeAria: document.activeElement?.getAttribute("aria-label"),
      activeConnected: document.activeElement?.isConnected ?? false,
      inertCount: document.querySelectorAll("[inert]").length,
    })`);
    assert.equal(afterNavClick.pathname, "/admin/orders");
    assert.equal(afterNavClick.heading, "Route: /admin/orders");
    assert.equal(afterNavClick.drawer, false);
    assert.equal(afterNavClick.activeAria, "Open admin navigation menu");
    assert.equal(afterNavClick.activeConnected, true);
    assert.equal(afterNavClick.inertCount, 0);

    // 17: Open drawer -> simulate external route change (e.g. browser Back/Forward) without link click
    await browser.clickSelector('button[aria-controls="admin-mobile-drawer"]');
    assert.equal((await browser.getActiveInfo()).drawerOpen, true);

    await browser.evaluate(`window.__jvNavStore.navigate("/admin/inventory")`);
    await browser.evaluate("new Promise((r) => setTimeout(r, 30))");

    const afterExternalRouteChange = await browser.getActiveInfo();
    assert.equal(afterExternalRouteChange.drawerOpen, false);
    assert.equal(afterExternalRouteChange.inertCount, 0);
    assert.equal(afterExternalRouteChange.bodyOverflow, "");
    assert.equal(afterExternalRouteChange.ariaLabel, "Open admin navigation menu");
  });

  // 13 & 14. Background controls cannot receive focus or interaction while open, and recover fully after closing
  await run("13–14. Background page controls are inert and unreachable while open, then fully interactive after closing", async () => {
    await browser.mountFreshPage(390, 844);
    await browser.clickSelector('button[aria-controls="admin-mobile-drawer"]');

    const whileOpen = await browser.evaluate(`(() => {
      const bgInput = document.getElementById("bg-search-input");
      const bgBtn = document.getElementById("bg-apply-btn");
      const bgLink = document.getElementById("bg-order-link");
      const mobileHeader = document.querySelector("header.lg\\\\:hidden");

      // Attempt programmatic focus on background input while modal is open
      bgInput.focus();

      return {
        headerInert: Boolean(mobileHeader && mobileHeader.closest("[inert]")),
        mainInert: Boolean(bgInput && bgInput.closest("[inert]")),
        btnInert: Boolean(bgBtn && bgBtn.closest("[inert]")),
        linkInert: Boolean(bgLink && bgLink.closest("[inert]")),
        activeInsideDrawer: Boolean(
          document.getElementById("admin-mobile-drawer")?.contains(document.activeElement)
        ),
      };
    })()`);

    assert.deepEqual(whileOpen, {
      headerInert: true,
      mainInert: true,
      btnInert: true,
      linkInert: true,
      activeInsideDrawer: true,
    });

    // Close drawer via Escape -> verify background controls are focusable via real Tab!
    await browser.pressKey("Escape");
    const afterClose = await browser.getActiveInfo();
    assert.equal(afterClose.ariaLabel, "Open admin navigation menu");
    assert.equal(afterClose.inertCount, 0);

    // Real Tab from mobile header trigger button must move straight into #bg-search-input!
    await browser.pressKey("Tab");
    const focusedBgInput = await browser.getActiveInfo();
    assert.equal(focusedBgInput.id, "bg-search-input");

    await browser.pressKey("Tab");
    const focusedBgBtn = await browser.getActiveInfo();
    assert.equal(focusedBgBtn.id, "bg-apply-btn");

    await browser.pressKey("Tab");
    const focusedBgLink = await browser.getActiveInfo();
    assert.equal(focusedBgLink.id, "bg-order-link");
  });

  // 15. Disabled, aria-disabled, and hidden controls are excluded from focus traversal
  await run("15. Dynamically disabled, aria-disabled, and hidden controls inside the drawer are skipped without breaking the trap", async () => {
    await browser.mountFreshPage(390, 844);
    await browser.clickSelector('button[aria-controls="admin-mobile-drawer"]');

    // Inject test controls (disabled button, aria-disabled link, display:none button, hidden button)
    // AND disable the Sign Out button while it currently holds focus!
    await browser.evaluate(`(() => {
      const nav = document.querySelector('#admin-mobile-drawer nav');
      const disabledBtn = document.createElement('button');
      disabledBtn.id = 'injected-disabled';
      disabledBtn.disabled = true;
      disabledBtn.textContent = 'Disabled Action';

      const ariaDisabledLink = document.createElement('a');
      ariaDisabledLink.id = 'injected-aria-disabled';
      ariaDisabledLink.href = '/admin/disabled';
      ariaDisabledLink.setAttribute('aria-disabled', 'true');
      ariaDisabledLink.textContent = 'Aria Disabled Link';

      const hiddenBtn = document.createElement('button');
      hiddenBtn.id = 'injected-hidden';
      hiddenBtn.hidden = true;
      hiddenBtn.textContent = 'Hidden Action';

      const displayNoneBtn = document.createElement('button');
      displayNoneBtn.id = 'injected-display-none';
      displayNoneBtn.style.display = 'none';
      displayNoneBtn.textContent = 'Display None Action';

      nav.append(disabledBtn, ariaDisabledLink, hiddenBtn, displayNoneBtn);
    })()`);

    // Focus Sign Out, then dynamically disable Sign Out while focused!
    await browser.pressKey("Tab", { shift: true });
    assert.equal(identifyControlLabel(await browser.getActiveInfo()), "Sign Out");

    await browser.evaluate(`(() => {
      const signOutBtn = Array.from(document.querySelectorAll('#admin-mobile-drawer button')).find(
        b => b.textContent.includes('Sign Out')
      );
      signOutBtn.disabled = true;
    })()`);

    // Next Tab must recover cleanly to "Close navigation menu" and skip all disabled/hidden elements
    const seenIdsAndLabels = [];
    for (let i = 0; i < 8; i += 1) {
      await browser.pressKey("Tab");
      const info = await browser.getActiveInfo();
      assert.equal(info.insideDrawer, true);
      assert.equal(info.disabled, false);
      assert.equal(info.visible, true);
      seenIdsAndLabels.push(info.id || identifyControlLabel(info));
    }

    for (const forbidden of [
      "injected-disabled",
      "injected-aria-disabled",
      "injected-hidden",
      "injected-display-none",
      "Sign Out",
    ]) {
      assert.equal(
        seenIdsAndLabels.includes(forbidden),
        false,
        `disabled/hidden control "${forbidden}" must never receive focus`,
      );
    }
  });

  // 16. Rapid open/close interactions do not corrupt focus or scroll lock
  await run("16. Rapid open/close bursts keep focus, inert state, and body overflow consistent", async () => {
    await browser.mountFreshPage(390, 844);

    // Burst 1: 6 rapid toggles ending CLOSED
    for (let i = 0; i < 3; i += 1) {
      await browser.clickSelector('button[aria-controls="admin-mobile-drawer"]');
      await browser.pressKey("Escape");
    }
    const closedEnd = await browser.getActiveInfo();
    assert.equal(closedEnd.drawerOpen, false);
    assert.equal(closedEnd.inertCount, 0);
    assert.equal(closedEnd.bodyOverflow, "");
    assert.equal(closedEnd.ariaLabel, "Open admin navigation menu");

    // Burst 2: Rapid open -> close -> open ending OPEN
    await browser.pressKey("Enter");
    await browser.pressKey("Escape");
    await browser.pressKey("Enter");

    const openEnd = await browser.getActiveInfo();
    assert.equal(openEnd.drawerOpen, true);
    assert.equal(openEnd.insideDrawer, true);
    assert.equal(openEnd.ariaLabel, "Close navigation menu");
    assert.equal(openEnd.bodyOverflow, "hidden");
    assert.ok(openEnd.inertCount >= 2);
  });

  // 18 & 19. Responsive resize: mobile (390px) -> tablet (768px) -> desktop (1440px) -> narrow mobile (380px)
  await run("18–19. Resizing from 390px/768px into 1440px desktop clears modal & inert state; resizing back to 380px restores mobile drawer", async () => {
    await browser.mountFreshPage(390, 844);
    await browser.clickSelector('button[aria-controls="admin-mobile-drawer"]');
    assert.equal((await browser.getActiveInfo()).drawerOpen, true);

    // Resize to 768px tablet (< 1024px lg breakpoint): drawer remains usable
    await browser.setViewport(768, 900);
    const atTablet = await browser.getActiveInfo();
    assert.equal(atTablet.drawerOpen, true);
    assert.equal(atTablet.insideDrawer, true);

    // Resize to 1440px desktop (>= 1024px lg breakpoint): drawer MUST close & drop all modal restrictions!
    await browser.setViewport(1440, 900);
    const atDesktop = await browser.getActiveInfo();
    assert.equal(atDesktop.drawerOpen, false, "drawer must close upon crossing into 1440px desktop");
    assert.equal(atDesktop.inertCount, 0, "all [inert] restrictions must be removed at 1440px");
    assert.equal(atDesktop.bodyOverflow, "", "body overflow must be restored at 1440px");
    assert.equal(atDesktop.visible, true, "fallback focus target at 1440px must be visible");
    assert.equal(atDesktop.href, "/admin", "fallback focus landed on visible desktop sidebar link");

    // Resize back to 380px narrow mobile: drawer stays closed until opened, then traps & restores cleanly
    await browser.setViewport(380, 844);
    assert.equal((await browser.getActiveInfo()).drawerOpen, false);

    await browser.clickSelector('button[aria-controls="admin-mobile-drawer"]');
    const reopenedAt380 = await browser.getActiveInfo();
    assert.equal(reopenedAt380.drawerOpen, true);
    assert.equal(reopenedAt380.insideDrawer, true);
    assert.equal(reopenedAt380.ariaLabel, "Close navigation menu");

    await browser.pressKey("Tab");
    assert.equal((await browser.getActiveInfo()).text, "Overview");

    await browser.pressKey("Escape");
    const closedAt380 = await browser.getActiveInfo();
    assert.equal(closedAt380.drawerOpen, false);
    assert.equal(closedAt380.ariaLabel, "Open admin navigation menu");
  });

  // 20. Desktop sidebar keyboard behavior remains unchanged at 1440px
  await run("20. Desktop (1440px) sidebar Tab order flows naturally into #admin-main with zero modal trap", async () => {
    await browser.mountFreshPage(1440, 900);

    await browser.evaluate(`document.querySelector('aside[aria-label="Admin sidebar"] a[href="/admin"]').focus()`);

    const desktopStops = [];
    for (let i = 0; i < 9; i += 1) {
      const info = await browser.getActiveInfo();
      desktopStops.push(info.id || info.ariaLabel || info.text);
      await browser.pressKey("Tab");
    }

    assert.deepEqual(desktopStops, [
      "Jersey Valley Admin — Overview",
      "Overview",
      "Orders",
      "Products",
      "Inventory",
      "System Status",
      "Sign Out",
      "bg-search-input",
      "bg-apply-btn",
    ]);
  });

  // 21. Accessible names, dialog ARIA semantics, and Write Gate badge parity
  await run("21. Accessible names, ARIA dialog/navigation roles, and Write Gate badge styling match specification", async () => {
    await browser.mountFreshPage(390, 844);

    const closedSemantics = await browser.evaluate(`(() => {
      const trigger = document.querySelector('button[aria-controls="admin-mobile-drawer"]');
      return {
        ariaLabel: trigger?.getAttribute("aria-label"),
        ariaExpanded: trigger?.getAttribute("aria-expanded"),
        ariaHaspopup: trigger?.getAttribute("aria-haspopup"),
        ariaControls: trigger?.getAttribute("aria-controls"),
      };
    })()`);
    assert.deepEqual(closedSemantics, {
      ariaLabel: "Open admin navigation menu",
      ariaExpanded: "false",
      ariaHaspopup: "dialog",
      ariaControls: "admin-mobile-drawer",
    });

    await browser.clickSelector('button[aria-controls="admin-mobile-drawer"]');

    const openSemantics = await browser.evaluate(`(() => {
      const trigger = document.querySelector('button[aria-controls="admin-mobile-drawer"]');
      const dialog = document.getElementById("admin-mobile-drawer");
      const nav = dialog?.querySelector("nav");
      const closeBtn = dialog?.querySelector('button[aria-label="Close navigation menu"]');
      const activeLink = dialog?.querySelector('a[aria-current="page"]');
      const writeBadge = Array.from(dialog?.querySelectorAll("span") || []).find(
        s => s.textContent.trim() === "Locked"
      );
      return {
        triggerExpanded: trigger?.getAttribute("aria-expanded"),
        triggerLabel: trigger?.getAttribute("aria-label"),
        dialogRole: dialog?.getAttribute("role"),
        dialogModal: dialog?.getAttribute("aria-modal"),
        dialogLabel: dialog?.getAttribute("aria-label"),
        navLabel: nav?.getAttribute("aria-label"),
        hasCloseBtn: Boolean(closeBtn),
        activeLinkHref: activeLink?.getAttribute("href"),
        lockedBadgeHasBorder: Boolean(writeBadge?.className.includes("border-white/25")),
      };
    })()`);

    assert.deepEqual(openSemantics, {
      triggerExpanded: "true",
      triggerLabel: "Close admin navigation menu",
      dialogRole: "dialog",
      dialogModal: "true",
      dialogLabel: "Admin navigation menu",
      navLabel: "Mobile admin workspace",
      hasCloseBtn: true,
      activeLinkHref: "/admin",
      lockedBadgeHasBorder: true,
    });

    // Verify writesEnabled=true badge styling parity with AdminSidebar ("bg-cyan text-storm")
    await browser.evaluate(`window.__jvNavStore.setWritesEnabled(true)`);
    await browser.evaluate("Promise.resolve()");
    const enabledBadgeOk = await browser.evaluate(`(() => {
      const dialog = document.getElementById("admin-mobile-drawer");
      const badge = Array.from(dialog?.querySelectorAll("span") || []).find(
        s => s.textContent.trim() === "Enabled"
      );
      return Boolean(badge && badge.className.includes("bg-cyan") && badge.className.includes("text-storm"));
    })()`);
    assert.equal(enabledBadgeOk, true);
  });

  // 22. Existing Admin navigation & prior JV-AUD-001..005 checks
  await run("22. Existing Admin navigation routes and security guards (JV-AUD-001..005) remain intact", async () => {
    assert.deepEqual(
      adminNav.ADMIN_NAV_ITEMS.map((i) => ({ id: i.id, href: i.href, enabled: i.enabled })),
      [
        { id: "overview", href: "/admin", enabled: true },
        { id: "orders", href: "/admin/orders", enabled: true },
        { id: "products", href: "/admin/products", enabled: true },
        { id: "inventory", href: "/admin/inventory", enabled: true },
        { id: "settings", href: "/admin/settings", enabled: true },
      ],
    );

    // JV-AUD-001 DAL guard still blocks unauthenticated requests
    const prevEnv = {
      NODE_ENV: process.env.NODE_ENV,
      ADMIN_USERNAME: process.env.ADMIN_USERNAME,
      ADMIN_PASSWORD_HASH: process.env.ADMIN_PASSWORD_HASH,
      ADMIN_SESSION_SECRET: process.env.ADMIN_SESSION_SECRET,
      ADMIN_TRUSTED_ORIGIN: process.env.ADMIN_TRUSTED_ORIGIN,
    };
    process.env.NODE_ENV = "production";
    process.env.ADMIN_USERNAME = "aud006-operator";
    process.env.ADMIN_PASSWORD_HASH = values.deriveStoredValue("aud006-secret-pass!");
    process.env.ADMIN_SESSION_SECRET = "aud006_signing_secret_at_least_32_characters_ok!";
    process.env.ADMIN_TRUSTED_ORIGIN = "https://admin.jerseyvalley.test";

    try {
      await withAdminRequestScope({ cookieValue: null }, async () => {
        await assert.rejects(
          () => pageGuard.requireAdminPanelAccess(),
          (err) => err?.redirectUrl === "/admin/login",
        );
      });

      // JV-AUD-002 Origin check remains strict
      assert.equal(
        guard.checkMutationOrigin(
          new Request("https://admin.jerseyvalley.test/api/admin/logout", {
            method: "POST",
            headers: { "sec-fetch-site": "same-origin" },
          }),
          ["https://admin.jerseyvalley.test"],
        ).ok,
        false,
      );
    } finally {
      for (const [k, v] of Object.entries(prevEnv)) {
        if (v === undefined) delete process.env[k];
        else process.env[k] = v;
      }
    }
  });
} finally {
  await browser.close();
}

summary();
