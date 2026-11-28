/**
 * Minimal local QA harness (no extra dependencies, no network, no database).
 *
 * - `installFetchMock` swaps global fetch for deterministic fixtures and records
 *   every request so tests can assert that no database mutation was attempted.
 * - `captureServerErrors` records server-side diagnostic output so tests can
 *   assert that credentials / customer data never reach the logs.
 * - `withAdminRequestScope` / `withAuthenticatedAdminContext` create isolated
 *   AsyncLocalStorage request cookie scopes for testing `requireAdminPanelAccess()`.
 */

import { AsyncLocalStorage } from "node:async_hooks";
import { createHmac, randomBytes, scryptSync } from "node:crypto";

const QA_DEFAULT_ADMIN_USER = "jv-qa-operator";
const QA_DEFAULT_SIGNING_SECRET = "qa_stage2_signing_secret_minimum_32_chars_long!";
const QA_DEFAULT_SALT_HEX = "0123456789abcdef0123456789abcdef";
const QA_DEFAULT_DERIVED_HEX = scryptSync(
  "qa-stage2-password-123!",
  Buffer.from(QA_DEFAULT_SALT_HEX, "hex"),
  64,
  { N: 16_384, r: 8, p: 1, maxmem: 64 * 1024 * 1024 },
).toString("hex");
const QA_DEFAULT_PASSWORD_HASH = `scrypt$16384$8$1$${QA_DEFAULT_SALT_HEX}$${QA_DEFAULT_DERIVED_HEX}`;

function issueQaAdminSessionToken({
  username = QA_DEFAULT_ADMIN_USER,
  signingKey = QA_DEFAULT_SIGNING_SECRET,
  nowSeconds = Math.floor(Date.now() / 1000),
  ttlSeconds = 3600,
} = {}) {
  const payload = {
    sub: username,
    iat: nowSeconds,
    exp: nowSeconds + ttlSeconds,
    jti: randomBytes(12).toString("hex"),
  };
  const payloadPart = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const sigPart = createHmac("sha256", signingKey)
    .update(payloadPart)
    .digest()
    .toString("base64url");
  return `v1.${payloadPart}.${sigPart}`;
}

/**
 * Runs `fn` inside a simulated single-request `AsyncLocalStorage` cookie scope.
 * Each invocation constructs a brand-new `cookieStore` object instance, mirroring
 * Next.js creating a fresh `ReadonlyRequestCookies` instance per HTTP request.
 */
export async function withAdminRequestScope(options = {}, fn) {
  const storage =
    globalThis.__JV_QA_REQUEST_STORAGE__ ??
    (globalThis.__JV_QA_REQUEST_STORAGE__ = new AsyncLocalStorage());

  const {
    cookieValue = null,
    cookieStore: customCookieStore = null,
    onCookiesCall = null,
    onCookieGet = null,
    onRedirect = null,
  } = options;

  const cookieStore =
    customCookieStore ??
    {
      get(name) {
        if (typeof onCookieGet === "function") onCookieGet(name);
        if (
          name === "jv_admin_session" &&
          typeof cookieValue === "string" &&
          cookieValue.length > 0
        ) {
          return { name, value: cookieValue };
        }
        return undefined;
      },
    };

  return await storage.run(
    { cookieStore, onCookiesCall, onRedirect },
    fn,
  );
}

/**
 * Sets up valid server-side Admin configuration env vars and an authenticated
 * per-request `jv_admin_session` cookie scope for Stage 2 service tests, then
 * restores all previous env vars afterward.
 */
export async function withAuthenticatedAdminContext(fn, envOverrides = {}) {
  const adminKeys = [
    "NODE_ENV",
    "ADMIN_USERNAME",
    "ADMIN_PASSWORD_HASH",
    "ADMIN_SESSION_SECRET",
    "ADMIN_TRUSTED_ORIGIN",
    "ADMIN_WRITES_ENABLED",
  ];
  const prev = {};
  for (const k of adminKeys) prev[k] = process.env[k];

  process.env.NODE_ENV = envOverrides.NODE_ENV ?? "production";
  process.env.ADMIN_USERNAME = envOverrides.ADMIN_USERNAME ?? QA_DEFAULT_ADMIN_USER;
  process.env.ADMIN_PASSWORD_HASH =
    envOverrides.ADMIN_PASSWORD_HASH ?? QA_DEFAULT_PASSWORD_HASH;
  process.env.ADMIN_SESSION_SECRET =
    envOverrides.ADMIN_SESSION_SECRET ?? QA_DEFAULT_SIGNING_SECRET;
  process.env.ADMIN_TRUSTED_ORIGIN =
    envOverrides.ADMIN_TRUSTED_ORIGIN ?? "https://admin.jerseyvalley.test";
  if (envOverrides.ADMIN_WRITES_ENABLED === undefined) {
    delete process.env.ADMIN_WRITES_ENABLED;
  } else {
    process.env.ADMIN_WRITES_ENABLED = envOverrides.ADMIN_WRITES_ENABLED;
  }

  const token = issueQaAdminSessionToken({
    username: process.env.ADMIN_USERNAME,
    signingKey: process.env.ADMIN_SESSION_SECRET,
  });

  try {
    return await withAdminRequestScope({ cookieValue: token }, fn);
  } finally {
    for (const k of adminKeys) {
      if (prev[k] === undefined) delete process.env[k];
      else process.env[k] = prev[k];
    }
  }
}

export function jsonResponse(status, body) {
  return new Response(body === undefined ? null : JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

export function installFetchMock(routes) {
  const calls = [];
  globalThis.fetch = async (input, init = {}) => {
    const url = typeof input === "string" ? input : input.url;
    const method = (init.method ?? "GET").toUpperCase();
    const body = typeof init.body === "string" ? safeParse(init.body) : null;
    calls.push({ url, method, body });
    for (const route of routes) {
      if (route.match(url, method)) {
        const result = route.respond({ url, method, body });
        return result instanceof Response
          ? result
          : jsonResponse(result.status ?? 200, result.body);
      }
    }
    return jsonResponse(404, {
      code: "MOCK404",
      message: `no fixture matched ${method} ${url}`,
    });
  };
  return calls;
}

function safeParse(text) {
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

export function captureServerErrors() {
  const lines = [];
  const original = console.error;
  console.error = (...args) => {
    lines.push(args.map(String).join(" "));
  };
  return {
    lines,
    restore() {
      console.error = original;
    },
  };
}

export function withSupabaseEnv(values) {
  const keys = ["NEXT_PUBLIC_SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY"];
  const previous = {};
  for (const key of keys) previous[key] = process.env[key];

  if (values) {
    process.env.NEXT_PUBLIC_SUPABASE_URL = values.url;
    process.env.SUPABASE_SERVICE_ROLE_KEY = values.key;
  } else {
    delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    delete process.env.SUPABASE_SERVICE_ROLE_KEY;
  }

  return () => {
    for (const key of keys) {
      if (previous[key] === undefined) delete process.env[key];
      else process.env[key] = previous[key];
    }
  };
}

export function createRunner() {
  const state = { passed: 0, failed: 0, failures: [] };
  return {
    async test(name, fn) {
      try {
        await fn();
        state.passed += 1;
        console.log(`  PASS  ${name}`);
      } catch (error) {
        state.failed += 1;
        state.failures.push(`${name} :: ${error.message}`);
        console.log(`  FAIL  ${name}\n        ${error.message}`);
      }
    },
    summary(label) {
      console.log(
        `\n${label}: ${state.passed} passed, ${state.failed} failed`,
      );
      if (state.failed > 0) {
        for (const failure of state.failures) console.log(`  - ${failure}`);
        process.exitCode = 1;
      }
      return state;
    },
  };
}

/** Fails if any recorded request used a mutating HTTP verb. */
export function assertNoMutation(calls, includePattern = /\/rest\/v1\//) {
  const mutation = calls.find(
    (call) =>
      includePattern.test(call.url) &&
      ["POST", "PATCH", "PUT", "DELETE"].includes(call.method),
  );
  if (mutation) {
    throw new Error(
      `unexpected database mutation: ${mutation.method} ${mutation.url}`,
    );
  }
}

const SENSITIVE_PATTERNS = [
  /sb_secret/i,
  /sb_publishable/i,
  /eyJ[A-Za-z0-9_-]{8,}/,
  /duplicate key/i,
  /violates/i,
  /constraint/i,
  /order_items/i,
  /public\.orders/i,
  /idempotency_key/i,
  /stock_quantity/i,
  /price_bdt/i,
  /order_phone/i,
  /delivery_address/i,
  /PGRST/i,
];

/** Fails if the user-facing payload leaks database internals. */
export function assertSafeUserPayload(payload, extraForbidden = []) {
  const text = JSON.stringify(payload);
  for (const pattern of SENSITIVE_PATTERNS) {
    if (pattern.test(text)) {
      throw new Error(`user payload leaked internal detail matching ${pattern}`);
    }
  }
  for (const forbidden of extraForbidden) {
    if (text.includes(forbidden)) {
      throw new Error(`user payload leaked "${forbidden}"`);
    }
  }
}
