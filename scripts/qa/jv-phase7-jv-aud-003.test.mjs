/**
 * PHASE 7 — JV-AUD-003 QA SUITE
 * Admin Login Rate-Limit and Username Validation Hardening
 *
 * Covers all 20 required verification scenarios using a live runtime spy on
 * `node:crypto` `scryptSync` (via `syncBuiltinESMExports()`):
 *
 *  1. Rate limiter runs before `scryptSync` (verified via live runtime spy + clock trace).
 *  2. Rate-limited request returns `429 ADMIN_RATE_LIMITED` + `Retry-After`.
 *  3. Rate-limited request causes zero `scryptSync` calls (both IP and username limits, even with valid password).
 *  4. Invalid password consumes rate-limit attempt.
 *  5. Invalid username cannot bypass rate limiting (including >64-char distinct usernames up to 200 chars).
 *  6. Whitespace-only username is rejected safely with zero `scryptSync` calls.
 *  7. Leading/trailing whitespace on valid username is normalized consistently across config, route, rate-limiter, and login comparison — while password whitespace is never trimmed.
 *  8. Case-sensitivity policy is preserved consistently (`"Operator"` !== `"operator"` fails auth while sharing the lowercase rate-limit bucket).
 *  9. Missing / empty / non-string / over-length username is rejected safely.
 * 10. Missing / empty / non-string / over-length password is rejected safely.
 * 11. Rate-limit reset / window expiry works as expected.
 * 12. Client identity handling with `JV_TRUSTED_PROXY=1` remains unchanged.
 * 13. Client identity handling without `JV_TRUSTED_PROXY=1` (including `VERCEL=1`) remains unchanged.
 * 14. Successful login still creates a valid session.
 * 15. Failed login never creates a session.
 * 16. Passwords, hashes, signing secrets, and tokens never appear in responses or logs.
 * 17. `JV-AUD-002` `Origin` validation remains enforced.
 * 18. Request body limit (`4,096` bytes -> `413 ADMIN_BODY_TOO_LARGE`) remains enforced.
 * 19. Logout behavior remains unchanged.
 * 20. `JV-AUD-001` DAL guard behavior remains unchanged.
 */

import assert from "node:assert/strict";
import { createRequire, syncBuiltinESMExports } from "node:module";
import {
  assertSafeUserPayload,
  captureServerErrors,
  createRunner,
  installFetchMock,
  withAdminRequestScope,
} from "./harness.mjs";

// Install runtime-spyable binding on CJS `node:crypto` BEFORE importing ESM modules,
// keeping live ESM `scryptSync` bindings synchronized via `syncBuiltinESMExports()`.
const require = createRequire(import.meta.url);
const cjsCrypto = require("node:crypto");
const realScryptSync = cjsCrypto.scryptSync;

let activeScryptObserver = null;
cjsCrypto.scryptSync = function spiedScryptSync(...args) {
  if (typeof activeScryptObserver === "function") {
    activeScryptObserver(args);
  }
  return realScryptSync.apply(this, args);
};
syncBuiltinESMExports();

const values = await import("@/lib/server/admin/values");
const session = await import("@/lib/server/admin/session");
const rateLimit = await import("@/lib/server/admin/rate-limit");
const http = await import("@/lib/server/admin/http");
const loginService = await import("@/lib/server/admin/login-service");
const pageGuard = await import("@/lib/server/admin/page-guard");
const dashboardService = await import("@/lib/server/admin/dashboard-service");
const loginRoute = await import("@/app/api/admin/login/route");
const logoutRoute = await import("@/app/api/admin/logout/route");
const sessionRoute = await import("@/app/api/admin/session/route");

const { run, summary } = (() => {
  const runner = createRunner();
  return {
    run: runner.test,
    summary: () =>
      runner.summary(
        "Phase 7 — JV-AUD-003 Login Rate-Limit & Username Validation Hardening",
      ),
  };
})();

const MOCK_USER = "jv-aud003-Operator";
const MOCK_PASSWORD = "aud003-Test-Password#99";
const MOCK_VERIFIER = (() => {
  const prev = activeScryptObserver;
  activeScryptObserver = null;
  try {
    return values.deriveStoredValue(MOCK_PASSWORD);
  } finally {
    activeScryptObserver = prev;
  }
})();
const MOCK_SIGNING_SECRET = "aud003_signing_secret_at_least_32_bytes_long_ok!";
const PROD_ORIGIN = "https://admin.jerseyvalley.test";

const ENV_KEYS = [
  "NODE_ENV",
  "ADMIN_USERNAME",
  "ADMIN_PASSWORD_HASH",
  "ADMIN_SESSION_SECRET",
  "ADMIN_TRUSTED_ORIGIN",
  "ADMIN_WRITES_ENABLED",
  "JV_TRUSTED_PROXY",
  "VERCEL",
  "NEXT_PUBLIC_SUPABASE_URL",
  "SUPABASE_SERVICE_ROLE_KEY",
];

async function withScryptSpy(fn) {
  const events = [];
  const prevObserver = activeScryptObserver;
  activeScryptObserver = (args) => {
    events.push({
      type: "scryptSync",
      candidateLength:
        typeof args[0] === "string"
          ? args[0].length
          : Buffer.byteLength(args[0] ?? ""),
    });
  };

  try {
    return await fn({
      get calls() {
        return events.length;
      },
      events,
      reset() {
        events.length = 0;
      },
    });
  } finally {
    activeScryptObserver = prevObserver;
  }
}

async function withAud003Env(overrides, fn) {
  const prevEnv = {};
  for (const key of ENV_KEYS) {
    prevEnv[key] = process.env[key];
  }

  const originalFetch = globalThis.fetch;
  const fetchCalls = installFetchMock([]);
  const errorCapture = captureServerErrors();
  rateLimit.resetAdminRateLimiters();

  const merged = {
    NODE_ENV: "production",
    ADMIN_USERNAME: MOCK_USER,
    ADMIN_PASSWORD_HASH: MOCK_VERIFIER,
    ADMIN_SESSION_SECRET: MOCK_SIGNING_SECRET,
    ADMIN_TRUSTED_ORIGIN: PROD_ORIGIN,
    ADMIN_WRITES_ENABLED: undefined,
    JV_TRUSTED_PROXY: undefined,
    VERCEL: undefined,
    NEXT_PUBLIC_SUPABASE_URL: undefined,
    SUPABASE_SERVICE_ROLE_KEY: undefined,
    ...overrides,
  };

  for (const key of ENV_KEYS) {
    if (merged[key] === undefined) {
      delete process.env[key];
    } else {
      process.env[key] = merged[key];
    }
  }

  try {
    await withScryptSpy(async (scryptSpy) => {
      await fn({
        scryptSpy,
        fetchCalls,
        errorLines: errorCapture.lines,
      });
    });

    assert.equal(
      fetchCalls.length,
      0,
      `unexpected fetch calls: ${JSON.stringify(fetchCalls)}`,
    );

    const combinedLogs = errorCapture.lines.join("\n");
    for (const secret of [MOCK_PASSWORD, MOCK_VERIFIER, MOCK_SIGNING_SECRET]) {
      assert.equal(
        combinedLogs.includes(secret),
        false,
        "server error output leaked a secret value",
      );
    }
  } finally {
    globalThis.fetch = originalFetch;
    errorCapture.restore();
    rateLimit.resetAdminRateLimiters();
    for (const key of ENV_KEYS) {
      if (prevEnv[key] === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = prevEnv[key];
      }
    }
  }
}

function makeLoginRequest({
  origin = PROD_ORIGIN,
  contentType = "application/json",
  body = { username: MOCK_USER, password: MOCK_PASSWORD },
  rawBody,
  headers = {},
} = {}) {
  const reqHeaders = new Headers();
  if (contentType !== null) reqHeaders.set("content-type", contentType);
  if (origin !== null) reqHeaders.set("origin", origin);
  for (const [k, v] of Object.entries(headers)) {
    if (v !== null && v !== undefined) reqHeaders.set(k, v);
  }

  const payload =
    rawBody !== undefined
      ? rawBody
      : body === null
        ? undefined
        : JSON.stringify(body);

  return new Request(`${PROD_ORIGIN}/api/admin/login`, {
    method: "POST",
    headers: reqHeaders,
    body: payload,
  });
}

function extractSessionToken(setCookie) {
  assert.ok(setCookie, "expected Set-Cookie header");
  const match = /^jv_admin_session=([^;]+);/.exec(setCookie);
  assert.ok(match && match[1].length > 0, "expected non-empty token in Set-Cookie");
  return match[1];
}

// 1. Rate limiter runs before scryptSync (runtime spy + clock order trace)
await run("1. Rate limiter runs before scryptSync (verified via live runtime spy)", async () => {
  await withAud003Env({ JV_TRUSTED_PROXY: "1" }, async () => {
    const trace = [];
    const realDateNow = Date.now;
    Date.now = () => {
      trace.push("rateLimitClock");
      return realDateNow.call(Date);
    };
    const prevObserver = activeScryptObserver;
    activeScryptObserver = () => {
      trace.push("scryptSync");
    };

    try {
      const res = await loginRoute.POST(
        makeLoginRequest({
          body: { username: MOCK_USER, password: "wrong-password-1" },
          headers: { "x-real-ip": "198.51.100.1" },
        }),
      );
      assert.equal(res.status, 401);

      const firstRateLimitCheck = trace.indexOf("rateLimitClock");
      const firstScryptCall = trace.indexOf("scryptSync");
      assert.ok(firstRateLimitCheck >= 0, "rate-limit check observed");
      assert.ok(
        firstScryptCall > firstRateLimitCheck,
        `expected rate-limit check (${firstRateLimitCheck}) before scryptSync (${firstScryptCall})`,
      );
      assert.equal(
        trace.filter((item) => item === "scryptSync").length,
        1,
        "expected exactly 1 scryptSync call on allowed request",
      );
    } finally {
      Date.now = realDateNow;
      activeScryptObserver = prevObserver;
    }
  });
});

// 2. Rate-limited request returns 429 + Retry-After
await run("2. Rate-limited request returns 429 ADMIN_RATE_LIMITED with Retry-After header", async () => {
  await withAud003Env({ JV_TRUSTED_PROXY: "1" }, async () => {
    for (let i = 0; i < rateLimit.ADMIN_LOGIN_RATE_LIMIT.maxFailuresPerIp; i += 1) {
      const fail = await loginRoute.POST(
        makeLoginRequest({
          body: { username: MOCK_USER, password: `wrong-${i}` },
          headers: { "x-real-ip": "198.51.100.2" },
        }),
      );
      assert.equal(fail.status, 401);
    }

    const blocked = await loginRoute.POST(
      makeLoginRequest({
        body: { username: MOCK_USER, password: MOCK_PASSWORD },
        headers: { "x-real-ip": "198.51.100.2" },
      }),
    );

    assert.equal(blocked.status, 429);
    const retryHeader = blocked.headers.get("retry-after");
    assert.ok(retryHeader, "expected Retry-After header");
    const retryAfterSeconds = Number(retryHeader);
    assert.ok(Number.isInteger(retryAfterSeconds) && retryAfterSeconds >= 1);
    assert.deepEqual(await blocked.json(), {
      ok: false,
      error: "ADMIN_RATE_LIMITED",
      retryAfterSeconds,
    });
  });
});

// 3. Rate-limited request causes zero scryptSync calls
await run("3. Rate-limited request causes zero scryptSync calls (IP limit and username limit)", async () => {
  await withAud003Env({ JV_TRUSTED_PROXY: "1" }, async ({ scryptSpy }) => {
    for (let i = 0; i < rateLimit.ADMIN_LOGIN_RATE_LIMIT.maxFailuresPerIp; i += 1) {
      await loginRoute.POST(
        makeLoginRequest({
          body: { username: MOCK_USER, password: `wrong-ip-${i}` },
          headers: { "x-real-ip": "198.51.100.3" },
        }),
      );
    }

    scryptSpy.reset();
    const ipBlocked = await loginRoute.POST(
      makeLoginRequest({
        body: { username: MOCK_USER, password: MOCK_PASSWORD },
        headers: { "x-real-ip": "198.51.100.3" },
      }),
    );
    assert.equal(ipBlocked.status, 429);
    assert.equal(scryptSpy.calls, 0, "expected 0 scryptSync calls when IP rate-limited");

    // Exhaust remaining 5 username failures across fresh IPs
    for (let i = 0; i < 5; i += 1) {
      await loginRoute.POST(
        makeLoginRequest({
          body: { username: MOCK_USER, password: `wrong-user-${i}` },
          headers: { "x-real-ip": `198.51.100.${20 + i}` },
        }),
      );
    }

    scryptSpy.reset();
    const userBlocked = await loginRoute.POST(
      makeLoginRequest({
        body: { username: MOCK_USER, password: MOCK_PASSWORD },
        headers: { "x-real-ip": "198.51.100.250" },
      }),
    );
    assert.equal(userBlocked.status, 429);
    assert.equal(scryptSpy.calls, 0, "expected 0 scryptSync calls when username rate-limited");
  });
});

// 4. Invalid password consumes rate-limit attempt
await run("4. Invalid password consumes rate-limit attempt", async () => {
  await withAud003Env({ JV_TRUSTED_PROXY: "1" }, async ({ scryptSpy }) => {
    assert.deepEqual(rateLimit.getAdminRateLimitState(), {
      ipKeys: 0,
      usernameKeys: 0,
    });

    const res = await loginRoute.POST(
      makeLoginRequest({
        body: { username: MOCK_USER, password: "wrong-password" },
        headers: { "x-real-ip": "203.0.113.4" },
      }),
    );
    assert.equal(res.status, 401);
    assert.equal(scryptSpy.calls, 1);
    assert.deepEqual(rateLimit.getAdminRateLimitState(), {
      ipKeys: 1,
      usernameKeys: 1,
    });
  });
});

// 5. Invalid username cannot bypass rate limiting
await run("5. Invalid username (including >64-char distinct usernames) cannot bypass rate limiting", async () => {
  await withAud003Env({ JV_TRUSTED_PROXY: "1" }, async ({ scryptSpy }) => {
    const prefix90 = "u".repeat(90);
    const userA = `${prefix90}-alpha`;
    const userB = `${prefix90}-bravo`;

    const resA = await loginRoute.POST(
      makeLoginRequest({
        body: { username: userA, password: MOCK_PASSWORD },
        headers: { "x-real-ip": "203.0.113.51" },
      }),
    );
    const resB = await loginRoute.POST(
      makeLoginRequest({
        body: { username: userB, password: MOCK_PASSWORD },
        headers: { "x-real-ip": "203.0.113.52" },
      }),
    );
    assert.equal(resA.status, 401);
    assert.equal(resB.status, 401);
    assert.equal(scryptSpy.calls, 2);
    assert.deepEqual(rateLimit.getAdminRateLimitState(), {
      ipKeys: 2,
      usernameKeys: 2,
    });

    // Unknown username hits per-username limit at 10 attempts even without trusted IP
    rateLimit.resetAdminRateLimiters();
    for (let i = 0; i < rateLimit.ADMIN_LOGIN_RATE_LIMIT.maxFailuresPerUsername; i += 1) {
      const r = await loginRoute.POST(
        makeLoginRequest({
          body: { username: "unknown-operator", password: `guess-${i}` },
        }),
      );
      assert.equal(r.status, 401);
    }

    scryptSpy.reset();
    const blocked = await loginRoute.POST(
      makeLoginRequest({
        body: { username: "unknown-operator", password: "guess-after-cap" },
      }),
    );
    assert.equal(blocked.status, 429);
    assert.equal(scryptSpy.calls, 0);
  });
});

// 6. Whitespace-only username is rejected
await run("6. Whitespace-only username is rejected safely with zero scryptSync calls", async () => {
  await withAud003Env({ JV_TRUSTED_PROXY: "1" }, async ({ scryptSpy }) => {
    for (const ws of [" ", "   ", "\t", "\n", "\r\n \t "]) {
      const res = await loginRoute.POST(
        makeLoginRequest({
          body: { username: ws, password: MOCK_PASSWORD },
          headers: { "x-real-ip": "203.0.113.6" },
        }),
      );
      assert.equal(res.status, 400);
      assert.equal(res.headers.get("set-cookie"), null);
      assert.deepEqual(await res.json(), {
        ok: false,
        error: "ADMIN_INVALID_INPUT",
      });
    }
    assert.equal(scryptSpy.calls, 0);

    // Direct service invocation defense-in-depth
    for (let i = 0; i < rateLimit.ADMIN_LOGIN_RATE_LIMIT.maxFailuresPerIp; i += 1) {
      const direct = loginService.attemptAdminLogin({
        username: "   ",
        password: MOCK_PASSWORD,
        ip: "203.0.113.66",
      });
      assert.deepEqual(direct, {
        ok: false,
        status: 401,
        error: "ADMIN_INVALID_CREDENTIALS",
      });
    }
    const directRateLimited = loginService.attemptAdminLogin({
      username: "   ",
      password: MOCK_PASSWORD,
      ip: "203.0.113.66",
    });
    assert.equal(directRateLimited.ok, false);
    assert.equal(directRateLimited.status, 429);
    assert.equal(scryptSpy.calls, 0);
  });
});

// 7. Leading/trailing whitespace on valid username is handled consistently
await run("7. Leading/trailing whitespace on valid username is normalized consistently while password whitespace is never trimmed", async () => {
  await withAud003Env(
    { ADMIN_USERNAME: `  ${MOCK_USER}  ` },
    async ({ scryptSpy }) => {
      const okRes = await loginRoute.POST(
        makeLoginRequest({
          body: { username: ` \t${MOCK_USER}\n `, password: MOCK_PASSWORD },
        }),
      );
      assert.equal(okRes.status, 200);
      assert.equal(scryptSpy.calls, 1);
      const token = extractSessionToken(okRes.headers.get("set-cookie"));
      const verified = session.verifyAdminSessionToken(token, MOCK_SIGNING_SECRET);
      assert.equal(verified.ok, true);
      assert.equal(verified.session.sub, MOCK_USER);

      // Password whitespace must NOT be trimmed
      scryptSpy.reset();
      const paddedPassRes = await loginRoute.POST(
        makeLoginRequest({
          body: { username: MOCK_USER, password: ` ${MOCK_PASSWORD} ` },
        }),
      );
      assert.equal(paddedPassRes.status, 401);
      assert.equal(paddedPassRes.headers.get("set-cookie"), null);
      assert.equal(scryptSpy.calls, 1);
    },
  );
});

// 8. Case-sensitivity policy is preserved consistently
await run("8. Case-sensitivity policy is preserved for authentication while case-variants share one rate-limit bucket", async () => {
  await withAud003Env({}, async ({ scryptSpy }) => {
    const lower = MOCK_USER.toLowerCase();
    const upper = MOCK_USER.toUpperCase();
    assert.notEqual(lower, MOCK_USER);
    assert.notEqual(upper, MOCK_USER);

    const lowerRes = await loginRoute.POST(
      makeLoginRequest({ body: { username: lower, password: MOCK_PASSWORD } }),
    );
    const upperRes = await loginRoute.POST(
      makeLoginRequest({ body: { username: upper, password: MOCK_PASSWORD } }),
    );
    assert.equal(lowerRes.status, 401);
    assert.equal(upperRes.status, 401);
    assert.equal(scryptSpy.calls, 2);
    assert.equal(rateLimit.getAdminRateLimitState().usernameKeys, 1);

    // Exhaust remaining 8 attempts using mixed case/whitespace variants
    for (let i = 0; i < 8; i += 1) {
      const variant = i % 2 === 0 ? ` ${lower} ` : ` ${upper} `;
      const res = await loginRoute.POST(
        makeLoginRequest({ body: { username: variant, password: "wrong" } }),
      );
      assert.equal(res.status, 401);
    }

    scryptSpy.reset();
    const blocked = await loginRoute.POST(
      makeLoginRequest({ body: { username: MOCK_USER, password: MOCK_PASSWORD } }),
    );
    assert.equal(blocked.status, 429);
    assert.equal(scryptSpy.calls, 0);
  });
});

// 9. Missing username is rejected safely
await run("9. Missing, empty, non-string, or >200-char username is rejected safely with zero scryptSync calls", async () => {
  await withAud003Env({}, async ({ scryptSpy }) => {
    const badPayloads = [
      {},
      { password: MOCK_PASSWORD },
      { username: undefined, password: MOCK_PASSWORD },
      { username: null, password: MOCK_PASSWORD },
      { username: "", password: MOCK_PASSWORD },
      { username: 123, password: MOCK_PASSWORD },
      { username: ["admin"], password: MOCK_PASSWORD },
      { username: "u".repeat(201), password: MOCK_PASSWORD },
    ];

    for (const body of badPayloads) {
      const res = await loginRoute.POST(makeLoginRequest({ body }));
      assert.equal(res.status, 400);
      assert.equal(res.headers.get("set-cookie"), null);
      assert.deepEqual(await res.json(), {
        ok: false,
        error: "ADMIN_INVALID_INPUT",
      });
    }
    assert.equal(scryptSpy.calls, 0);
  });
});

// 10. Missing password is rejected safely
await run("10. Missing, empty, non-string, or >200-char password is rejected safely with zero scryptSync calls", async () => {
  await withAud003Env({}, async ({ scryptSpy }) => {
    const badPayloads = [
      { username: MOCK_USER },
      { username: MOCK_USER, password: undefined },
      { username: MOCK_USER, password: null },
      { username: MOCK_USER, password: "" },
      { username: MOCK_USER, password: 999 },
      { username: MOCK_USER, password: ["pass"] },
      { username: MOCK_USER, password: "p".repeat(201) },
    ];

    for (const body of badPayloads) {
      const res = await loginRoute.POST(makeLoginRequest({ body }));
      assert.equal(res.status, 400);
      assert.equal(res.headers.get("set-cookie"), null);
      assert.deepEqual(await res.json(), {
        ok: false,
        error: "ADMIN_INVALID_INPUT",
      });
    }
    assert.equal(scryptSpy.calls, 0);
  });
});

// 11. Rate-limit reset / window expiry works as expected
await run("11. Rate-limit reset on successful login and window expiry works as expected", async () => {
  await withAud003Env({ JV_TRUSTED_PROXY: "1" }, async () => {
    for (let i = 0; i < 4; i += 1) {
      const fail = await loginRoute.POST(
        makeLoginRequest({
          body: { username: ` ${MOCK_USER.toLowerCase()} `, password: "wrong" },
          headers: { "x-real-ip": "198.51.100.11" },
        }),
      );
      assert.equal(fail.status, 401);
    }
    assert.deepEqual(rateLimit.getAdminRateLimitState(), {
      ipKeys: 1,
      usernameKeys: 1,
    });

    const ok = await loginRoute.POST(
      makeLoginRequest({
        body: { username: ` ${MOCK_USER} `, password: MOCK_PASSWORD },
        headers: { "x-real-ip": "198.51.100.11" },
      }),
    );
    assert.equal(ok.status, 200);
    assert.deepEqual(rateLimit.getAdminRateLimitState(), {
      ipKeys: 0,
      usernameKeys: 0,
    });

    const t0 = 1_800_000_000_000;
    for (let i = 0; i < rateLimit.ADMIN_LOGIN_RATE_LIMIT.maxFailuresPerIp; i += 1) {
      rateLimit.recordAdminLoginFailure({
        ip: "198.51.100.12",
        username: MOCK_USER,
        now: t0,
      });
    }
    assert.equal(
      rateLimit.checkAdminLoginRateLimit({
        ip: "198.51.100.12",
        username: MOCK_USER,
        now: t0 + 500,
      }).allowed,
      false,
    );
    assert.equal(
      rateLimit.checkAdminLoginRateLimit({
        ip: "198.51.100.12",
        username: MOCK_USER,
        now: t0 + rateLimit.ADMIN_LOGIN_RATE_LIMIT.windowMs + 1_000,
      }).allowed,
      true,
    );
  });
});

// 12. Client identity handling with JV_TRUSTED_PROXY=1 remains unchanged
await run("12. Client identity handling with JV_TRUSTED_PROXY=1 remains unchanged", async () => {
  await withAud003Env({ JV_TRUSTED_PROXY: "1" }, async () => {
    const reqRealIp = new Request(`${PROD_ORIGIN}/api/admin/login`, {
      method: "POST",
      headers: {
        "x-real-ip": " 203.0.113.12 ",
        "x-forwarded-for": "10.0.0.1, 203.0.113.99",
      },
    });
    assert.deepEqual(rateLimit.getAdminClientIdentity(reqRealIp), {
      key: "203.0.113.12",
      trusted: true,
      source: "proxy-real-ip",
    });

    const reqForwarded = new Request(`${PROD_ORIGIN}/api/admin/login`, {
      method: "POST",
      headers: {
        "x-forwarded-for": "10.0.0.1, 198.51.100.120 ",
      },
    });
    assert.deepEqual(rateLimit.getAdminClientIdentity(reqForwarded), {
      key: "198.51.100.120",
      trusted: true,
      source: "proxy-forwarded",
    });
  });
});

// 13. Client identity handling without JV_TRUSTED_PROXY=1 remains unchanged
await run("13. Client identity handling without JV_TRUSTED_PROXY=1 (including VERCEL=1) remains unchanged", async () => {
  await withAud003Env(
    { JV_TRUSTED_PROXY: undefined, VERCEL: "1" },
    async () => {
      const req = new Request(`${PROD_ORIGIN}/api/admin/login`, {
        method: "POST",
        headers: {
          "x-real-ip": "203.0.113.13",
          "x-forwarded-for": "198.51.100.13",
          "x-vercel-forwarded-for": "192.0.2.13",
        },
      });
      assert.deepEqual(rateLimit.getAdminClientIdentity(req), {
        key: null,
        trusted: false,
        source: "none",
      });
    },
  );
});

// 14. Successful login still creates a valid session
await run("14. Successful login creates a valid signed session cookie accepted by /api/admin/session", async () => {
  await withAud003Env({}, async () => {
    const res = await loginRoute.POST(makeLoginRequest());
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), { ok: true });

    const setCookie = res.headers.get("set-cookie");
    const token = extractSessionToken(setCookie);
    assert.match(setCookie, /HttpOnly/);
    assert.match(setCookie, /SameSite=Strict/);
    assert.match(setCookie, /Path=\//);
    assert.match(setCookie, /Secure/);

    const sessionRes = await sessionRoute.GET(
      new Request(`${PROD_ORIGIN}/api/admin/session`, {
        method: "GET",
        headers: { cookie: `${session.ADMIN_SESSION_COOKIE}=${token}` },
      }),
    );
    assert.equal(sessionRes.status, 200);
    assert.deepEqual(await sessionRes.json(), { authenticated: true });
  });
});

// 15. Failed login never creates a session
await run("15. Failed login never creates a session cookie across 400, 401, 403, 413, 429, and 503", async () => {
  await withAud003Env({ JV_TRUSTED_PROXY: "1" }, async () => {
    const bad400 = await loginRoute.POST(
      makeLoginRequest({ body: { username: "   ", password: MOCK_PASSWORD } }),
    );
    assert.equal(bad400.status, 400);
    assert.equal(bad400.headers.get("set-cookie"), null);

    const bad403 = await loginRoute.POST(
      makeLoginRequest({ origin: "https://evil.example" }),
    );
    assert.equal(bad403.status, 403);
    assert.equal(bad403.headers.get("set-cookie"), null);

    const bad413 = await loginRoute.POST(
      makeLoginRequest({
        rawBody: JSON.stringify({
          username: MOCK_USER,
          password: MOCK_PASSWORD,
          pad: "x".repeat(http.ADMIN_MAX_BODY_BYTES + 128),
        }),
      }),
    );
    assert.equal(bad413.status, 413);
    assert.equal(bad413.headers.get("set-cookie"), null);

    for (let i = 0; i < rateLimit.ADMIN_LOGIN_RATE_LIMIT.maxFailuresPerIp; i += 1) {
      const bad401 = await loginRoute.POST(
        makeLoginRequest({
          body: { username: MOCK_USER, password: `wrong-${i}` },
          headers: { "x-real-ip": "198.51.100.15" },
        }),
      );
      assert.equal(bad401.status, 401);
      assert.equal(bad401.headers.get("set-cookie"), null);
    }

    const bad429 = await loginRoute.POST(
      makeLoginRequest({
        body: { username: MOCK_USER, password: MOCK_PASSWORD },
        headers: { "x-real-ip": "198.51.100.15" },
      }),
    );
    assert.equal(bad429.status, 429);
    assert.equal(bad429.headers.get("set-cookie"), null);
  });

  await withAud003Env({ ADMIN_USERNAME: "" }, async () => {
    const bad503 = await loginRoute.POST(makeLoginRequest());
    assert.equal(bad503.status, 503);
    assert.equal(bad503.headers.get("set-cookie"), null);
  });
});

// 16. Passwords, hashes, signing secrets, and tokens never appear in responses or logs
await run("16. Passwords, hashes, signing secrets, and session tokens never appear in responses or logs", async () => {
  await withAud003Env({}, async ({ errorLines }) => {
    const okRes = await loginRoute.POST(makeLoginRequest());
    const okRaw = await okRes.text();
    const okJson = JSON.parse(okRaw);
    const token = extractSessionToken(okRes.headers.get("set-cookie"));

    assertSafeUserPayload(okJson, [
      MOCK_PASSWORD,
      MOCK_VERIFIER,
      MOCK_SIGNING_SECRET,
      token,
    ]);
    assert.equal(okRaw.includes(token), false);

    const failRes = await loginRoute.POST(
      makeLoginRequest({ body: { username: MOCK_USER, password: MOCK_PASSWORD + "-wrong" } }),
    );
    const failRaw = await failRes.text();
    const failJson = JSON.parse(failRaw);
    assertSafeUserPayload(failJson, [
      MOCK_PASSWORD,
      MOCK_VERIFIER,
      MOCK_SIGNING_SECRET,
      token,
    ]);

    assert.equal(errorLines.join("\n").includes(token), false);
  });
});

// 17. JV-AUD-002 Origin validation remains enforced
await run("17. JV-AUD-002 strict Origin validation remains enforced (0 scryptSync calls)", async () => {
  await withAud003Env({}, async ({ scryptSpy }) => {
    const missingOrigin = await loginRoute.POST(
      makeLoginRequest({
        origin: null,
        headers: { "sec-fetch-site": "same-origin" },
      }),
    );
    assert.equal(missingOrigin.status, 403);
    assert.deepEqual(await missingOrigin.json(), {
      ok: false,
      error: "ADMIN_CSRF_REJECTED",
    });

    const wrongOrigin = await loginRoute.POST(
      makeLoginRequest({
        origin: "https://attacker.jerseyvalley.test",
      }),
    );
    assert.equal(wrongOrigin.status, 403);
    assert.equal(scryptSpy.calls, 0);
  });
});

// 18. Request body limit remains enforced
await run("18. Request body limit (4096 bytes -> 413 ADMIN_BODY_TOO_LARGE) remains enforced (0 scryptSync calls)", async () => {
  await withAud003Env({}, async ({ scryptSpy }) => {
    const res = await loginRoute.POST(
      makeLoginRequest({
        rawBody: JSON.stringify({
          username: MOCK_USER,
          password: MOCK_PASSWORD,
          extra: "a".repeat(http.ADMIN_MAX_BODY_BYTES + 64),
        }),
      }),
    );
    assert.equal(res.status, 413);
    assert.deepEqual(await res.json(), {
      ok: false,
      error: "ADMIN_BODY_TOO_LARGE",
    });
    assert.equal(scryptSpy.calls, 0);
  });
});

// 19. Logout behavior remains unchanged
await run("19. POST /api/admin/logout behavior remains unchanged", async () => {
  await withAud003Env({}, async () => {
    const noOrigin = await logoutRoute.POST(
      new Request(`${PROD_ORIGIN}/api/admin/logout`, {
        method: "POST",
        headers: { "sec-fetch-site": "same-origin" },
      }),
    );
    assert.equal(noOrigin.status, 403);

    const ok = await logoutRoute.POST(
      new Request(`${PROD_ORIGIN}/api/admin/logout`, {
        method: "POST",
        headers: { origin: PROD_ORIGIN },
      }),
    );
    assert.equal(ok.status, 200);
    assert.deepEqual(await ok.json(), { ok: true });
    const cleared = ok.headers.get("set-cookie") ?? "";
    assert.match(cleared, /^jv_admin_session=;/);
    assert.match(cleared, /Max-Age=0/);
    assert.match(cleared, /HttpOnly/);
    assert.match(cleared, /SameSite=Strict/);
  });
});

// 20. JV-AUD-001 DAL guard behavior remains unchanged
await run("20. JV-AUD-001 requireAdminPanelAccess() DAL guard behavior remains unchanged", async () => {
  await withAud003Env({}, async ({ fetchCalls }) => {
    await withAdminRequestScope({ cookieValue: null }, async () => {
      await assert.rejects(
        () => dashboardService.fetchAdminDashboardOverview(),
        (err) =>
          err instanceof Error &&
          err.redirectUrl === "/admin/login" &&
          /^NEXT_REDIRECT;replace;\/admin\/login;307;/.test(String(err.digest ?? "")),
      );
    });
    assert.equal(fetchCalls.length, 0);

    const loginRes = await loginRoute.POST(makeLoginRequest());
    const validToken = extractSessionToken(loginRes.headers.get("set-cookie"));
    await withAdminRequestScope({ cookieValue: validToken }, async () => {
      const access = await pageGuard.requireAdminPanelAccess();
      assert.deepEqual(access, {
        status: "authenticated",
        writesEnabled: false,
      });
    });
  });
});

summary();
