/**
 * PHASE 7 — STEP 3: Admin Login, Logout & Session API QA Suite
 *
 * Covers:
 * - Successful login and Set-Cookie issuance
 * - Wrong username, wrong password, and both wrong (identical generic failures)
 * - Rate limiting before password verification + Retry-After header
 * - Password verification executes even when username is wrong (after rate-limit check)
 * - Missing, malformed, non-JSON, invalid UTF-8, and oversized request bodies (including stream without Content-Length)
 * - Trusted and rejected Origin / Sec-Fetch-Site validation on login and logout
 * - Cookie security attributes (HttpOnly, SameSite=Strict, Path=/, Max-Age, Secure in production)
 * - Session endpoint with valid, missing, expired, tampered, wrong-subject, and rotated-key cookies
 * - Idempotent logout with and without cookies
 * - Missing / invalid server configuration fail-closed (503)
 * - Zero token, password, verifier, or signing-secret leakage in bodies or logs
 * - Zero Supabase or external network activity
 *
 * Mocked credentials only. Environment variables and fetch are restored after each test.
 */

import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import {
  assertSafeUserPayload,
  captureServerErrors,
  createRunner,
  installFetchMock,
} from "./harness.mjs";

const config = await import("@/lib/server/admin/config");
const values = await import("@/lib/server/admin/values");
const session = await import("@/lib/server/admin/session");
const limit = await import("@/lib/server/admin/rate-limit");
const http = await import("@/lib/server/admin/http");
const loginService = await import("@/lib/server/admin/login-service");
const loginRoute = await import("@/app/api/admin/login/route");
const logoutRoute = await import("@/app/api/admin/logout/route");
const sessionRoute = await import("@/app/api/admin/session/route");

const { run, summary } = (() => {
  const runner = createRunner();
  return {
    run: runner.test,
    summary: () => runner.summary("Phase 7 login/logout/session API"),
  };
})();

// -----------------------------------------------------------------------------
// Mocked test-only credentials (generated ephemerally in memory)
// -----------------------------------------------------------------------------

const MOCK_USER = "mock-admin-operator";
const MOCK_PASSWORD = "mock-only-password-step3!";
const MOCK_VERIFIER = values.deriveStoredValue(MOCK_PASSWORD);
const MOCK_SIGNING_SECRET = "s".repeat(48);
const MOCK_TRUSTED_ORIGIN = "https://admin.jerseyvalley.test";

const FORBIDDEN_SECRETS = [
  MOCK_PASSWORD,
  MOCK_VERIFIER,
  MOCK_SIGNING_SECRET,
];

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

async function withIsolatedTestEnv(overrides, fn) {
  const previousEnv = {};
  for (const key of ENV_KEYS) {
    previousEnv[key] = process.env[key];
  }

  const originalFetch = globalThis.fetch;
  const fetchCalls = installFetchMock([]);
  const errorCapture = captureServerErrors();

  limit.resetAdminRateLimiters();

  const merged = {
    NODE_ENV: "production",
    ADMIN_USERNAME: MOCK_USER,
    ADMIN_PASSWORD_HASH: MOCK_VERIFIER,
    ADMIN_SESSION_SECRET: MOCK_SIGNING_SECRET,
    ADMIN_TRUSTED_ORIGIN: MOCK_TRUSTED_ORIGIN,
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
    await fn({ fetchCalls, errorLines: errorCapture.lines });

    // Assert zero network or Supabase calls occurred during any test
    assert.equal(
      fetchCalls.length,
      0,
      `unexpected network/Supabase fetch calls: ${JSON.stringify(fetchCalls)}`,
    );

    // Assert no secret ever reached console.error
    const combinedLogs = errorCapture.lines.join("\n");
    for (const secret of FORBIDDEN_SECRETS) {
      assert.equal(
        combinedLogs.includes(secret),
        false,
        "secret leaked into server error logs",
      );
    }
  } finally {
    errorCapture.restore();
    globalThis.fetch = originalFetch;
    limit.resetAdminRateLimiters();

    for (const key of ENV_KEYS) {
      if (previousEnv[key] === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = previousEnv[key];
      }
    }
  }
}

function makeLoginRequest({
  body = { username: MOCK_USER, password: MOCK_PASSWORD },
  rawBody,
  contentType = "application/json",
  origin = MOCK_TRUSTED_ORIGIN,
  fetchSite,
  headers: extraHeaders = {},
} = {}) {
  const headers = new Headers();
  if (contentType !== null) headers.set("content-type", contentType);
  if (origin !== null && origin !== undefined) headers.set("origin", origin);
  if (fetchSite !== undefined) headers.set("sec-fetch-site", fetchSite);

  for (const [k, v] of Object.entries(extraHeaders)) {
    if (v !== undefined && v !== null) headers.set(k, v);
  }

  const payloadBody =
    rawBody !== undefined
      ? rawBody
      : body !== null
        ? JSON.stringify(body)
        : undefined;

  return new Request(`${MOCK_TRUSTED_ORIGIN}/api/admin/login`, {
    method: "POST",
    headers,
    body: payloadBody,
  });
}

function makeLogoutRequest({
  origin = MOCK_TRUSTED_ORIGIN,
  fetchSite,
  cookie,
} = {}) {
  const headers = new Headers();
  if (origin !== null && origin !== undefined) headers.set("origin", origin);
  if (fetchSite !== undefined) headers.set("sec-fetch-site", fetchSite);
  if (cookie !== undefined) headers.set("cookie", cookie);

  return new Request(`${MOCK_TRUSTED_ORIGIN}/api/admin/logout`, {
    method: "POST",
    headers,
  });
}

function makeSessionRequest({ cookie, origin } = {}) {
  const headers = new Headers();
  if (cookie !== undefined) headers.set("cookie", cookie);
  if (origin !== undefined) headers.set("origin", origin);

  return new Request(`${MOCK_TRUSTED_ORIGIN}/api/admin/session`, {
    method: "GET",
    headers,
  });
}

function extractTokenFromSetCookie(setCookieHeader) {
  assert.equal(typeof setCookieHeader, "string");
  const firstPart = setCookieHeader.split(";")[0]?.trim() ?? "";
  const prefix = `${session.ADMIN_SESSION_COOKIE}=`;
  assert.equal(
    firstPart.startsWith(prefix),
    true,
    `Set-Cookie did not start with ${prefix}`,
  );
  return firstPart.slice(prefix.length);
}

function assertStandardSecurityHeaders(response) {
  const cacheControl = response.headers.get("cache-control") ?? "";
  assert.match(cacheControl, /no-store/i);
  assert.equal(response.headers.get("vary"), "Cookie");
  assert.match(response.headers.get("content-type") ?? "", /application\/json/i);
}

function assertNoSecretLeakage(bodyObject, rawText, tokenIfAny = null) {
  const forbidden = [...FORBIDDEN_SECRETS];
  if (tokenIfAny) forbidden.push(tokenIfAny);

  assertSafeUserPayload(bodyObject, forbidden);
  for (const item of forbidden) {
    assert.equal(
      rawText.includes(item),
      false,
      "response body leaked sensitive value",
    );
  }
  assert.equal(
    /v1\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/.test(rawText),
    false,
    "response body leaked a signed session token",
  );
  assert.equal(
    rawText.includes("scrypt$"),
    false,
    "response body leaked scrypt verifier format",
  );
}

// -----------------------------------------------------------------------------
// 1. Successful login & cookie security attributes
// -----------------------------------------------------------------------------

await run("POST /api/admin/login succeeds with valid credentials and sets hardened HttpOnly cookie", async () => {
  await withIsolatedTestEnv({}, async () => {
    const response = await loginRoute.POST(makeLoginRequest());
    const rawText = await response.text();
    const json = JSON.parse(rawText);

    assert.equal(response.status, 200);
    assert.deepEqual(json, { ok: true });
    assertStandardSecurityHeaders(response);

    const setCookie = response.headers.get("set-cookie");
    assert.ok(setCookie, "expected Set-Cookie header");
    assert.match(setCookie, /^jv_admin_session=v1\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+;/);
    assert.match(setCookie, /;\s*Path=\//);
    assert.match(setCookie, /;\s*HttpOnly\b/);
    assert.match(setCookie, /;\s*SameSite=Strict\b/);
    assert.match(setCookie, /;\s*Max-Age=28800\b/);
    assert.match(setCookie, /;\s*Secure\b/);

    const token = extractTokenFromSetCookie(setCookie);
    const verified = session.verifyAdminSessionToken(token, MOCK_SIGNING_SECRET);
    assert.equal(verified.ok, true);
    assert.equal(verified.session.sub, MOCK_USER);

    // Ensure token and secrets never enter response JSON body
    assertNoSecretLeakage(json, rawText, token);
  });
});

await run("cookie Secure flag adapts to NODE_ENV while preserving HttpOnly and SameSite=Strict", async () => {
  await withIsolatedTestEnv(
    {
      NODE_ENV: "development",
      ADMIN_TRUSTED_ORIGIN: "http://localhost:3000",
    },
    async () => {
      const response = await loginRoute.POST(
        makeLoginRequest({ origin: "http://localhost:3000" }),
      );
      assert.equal(response.status, 200);

      const setCookie = response.headers.get("set-cookie");
      assert.ok(setCookie);
      assert.match(setCookie, /HttpOnly/);
      assert.match(setCookie, /SameSite=Strict/);
      assert.match(setCookie, /Path=\//);
      assert.match(setCookie, /Max-Age=28800/);
      assert.equal(/;\s*Secure\b/.test(setCookie), false);
    },
  );
});

// -----------------------------------------------------------------------------
// 2. Generic credential failures & anti-enumeration verification order
// -----------------------------------------------------------------------------

await run("wrong username, wrong password, and both wrong return identical 401 responses without cookies", async () => {
  await withIsolatedTestEnv({}, async () => {
    const wrongUserRes = await loginRoute.POST(
      makeLoginRequest({
        body: { username: "wrong-operator", password: MOCK_PASSWORD },
      }),
    );
    const wrongPassRes = await loginRoute.POST(
      makeLoginRequest({
        body: { username: MOCK_USER, password: "wrong-password-12345" },
      }),
    );
    const bothWrongRes = await loginRoute.POST(
      makeLoginRequest({
        body: { username: "wrong-operator", password: "wrong-password-12345" },
      }),
    );

    const wrongUserText = await wrongUserRes.text();
    const wrongPassText = await wrongPassRes.text();
    const bothWrongText = await bothWrongRes.text();

    assert.equal(wrongUserRes.status, 401);
    assert.equal(wrongPassRes.status, 401);
    assert.equal(bothWrongRes.status, 401);

    assert.equal(wrongUserRes.headers.get("set-cookie"), null);
    assert.equal(wrongPassRes.headers.get("set-cookie"), null);
    assert.equal(bothWrongRes.headers.get("set-cookie"), null);

    // Byte-for-byte identical response bodies
    assert.equal(wrongUserText, wrongPassText);
    assert.equal(wrongPassText, bothWrongText);

    const parsed = JSON.parse(wrongUserText);
    assert.deepEqual(parsed, {
      ok: false,
      error: "ADMIN_INVALID_CREDENTIALS",
    });

    assertNoSecretLeakage(parsed, wrongUserText);
  });
});

await run("password verification still runs for an incorrect username when not rate-limited", async () => {
  await withIsolatedTestEnv({}, async () => {
    const loginServiceSource = readFileSync(
      path.join(process.cwd(), "src/lib/server/admin/login-service.ts"),
      "utf8",
    );

    // Locate calls inside attemptAdminLogin body
    const fnStart = loginServiceSource.indexOf("export function attemptAdminLogin");
    assert.ok(fnStart >= 0, "attemptAdminLogin found");
    const fnBody = loginServiceSource.slice(fnStart);

    const rateLimitIndex = fnBody.indexOf("checkAdminLoginRateLimit(");
    const verifyPasswordIndex = fnBody.indexOf("verifyStoredValue(");
    const verifyUserIndex = fnBody.indexOf("constantTimeStringEqual(");
    const failureBranchIndex = fnBody.indexOf("if (!usernameValid || !passwordValid)");

    assert.ok(rateLimitIndex > 0, "checkAdminLoginRateLimit call present");
    assert.ok(
      verifyPasswordIndex > rateLimitIndex,
      "rate limit check happens before password verification",
    );
    assert.ok(
      verifyUserIndex > verifyPasswordIndex,
      "password verification runs unconditionally before username check",
    );
    assert.ok(
      failureBranchIndex > verifyUserIndex,
      "branching occurs only after both password and username checks finish",
    );

    // Confirm wrong username still runs scrypt derivation (~ms cost, non-instant) and records failure
    const res = loginService.attemptAdminLogin({
      username: "nonexistent-admin",
      password: MOCK_PASSWORD,
      ip: "203.0.113.55",
    });
    assert.deepEqual(res, {
      ok: false,
      status: 401,
      error: "ADMIN_INVALID_CREDENTIALS",
    });
    assert.deepEqual(limit.getAdminRateLimitState(), {
      ipKeys: 1,
      usernameKeys: 1,
    });
  });
});

// -----------------------------------------------------------------------------
// 3. Rate limiting & Retry-After behaviour
// -----------------------------------------------------------------------------

await run("per-username rate limit returns 429 with Retry-After and blocks even valid password", async () => {
  await withIsolatedTestEnv({}, async () => {
    for (
      let i = 0;
      i < limit.ADMIN_LOGIN_RATE_LIMIT.maxFailuresPerUsername;
      i += 1
    ) {
      const failRes = await loginRoute.POST(
        makeLoginRequest({
          body: { username: MOCK_USER, password: `wrong-pass-${i}` },
        }),
      );
      assert.equal(failRes.status, 401);
    }

    // Next attempt — even with the CORRECT password — must be blocked BEFORE password verification
    const blockedRes = await loginRoute.POST(
      makeLoginRequest({
        body: { username: MOCK_USER, password: MOCK_PASSWORD },
      }),
    );

    const rawText = await blockedRes.text();
    const json = JSON.parse(rawText);

    assert.equal(blockedRes.status, 429);
    assert.equal(blockedRes.headers.get("set-cookie"), null);
    assertStandardSecurityHeaders(blockedRes);

    const retryHeader = blockedRes.headers.get("retry-after");
    assert.ok(retryHeader, "expected Retry-After header on 429");
    const retrySeconds = Number(retryHeader);
    assert.ok(Number.isInteger(retrySeconds) && retrySeconds > 0);

    assert.deepEqual(json, {
      ok: false,
      error: "ADMIN_RATE_LIMITED",
      retryAfterSeconds: retrySeconds,
    });
    assertNoSecretLeakage(json, rawText);
  });
});

await run("per-IP rate limit triggers at 5 failures when JV_TRUSTED_PROXY=1, ignored when unset", async () => {
  // Default (JV_TRUSTED_PROXY unset): spoofed x-real-ip headers are ignored
  await withIsolatedTestEnv({ JV_TRUSTED_PROXY: undefined }, async () => {
    for (let i = 0; i < 6; i += 1) {
      const res = await loginRoute.POST(
        makeLoginRequest({
          body: { username: `distinct-user-${i}`, password: "wrong-password" },
          headers: { "x-real-ip": "198.51.100.42" },
        }),
      );
      assert.equal(res.status, 401);
    }
    assert.equal(limit.getAdminRateLimitState().ipKeys, 0);
  });

  // Explicit proxy trust enabled: 5 failures from same IP across distinct usernames block the 6th
  await withIsolatedTestEnv({ JV_TRUSTED_PROXY: "1" }, async () => {
    for (
      let i = 0;
      i < limit.ADMIN_LOGIN_RATE_LIMIT.maxFailuresPerIp;
      i += 1
    ) {
      const res = await loginRoute.POST(
        makeLoginRequest({
          body: { username: `distinct-user-${i}`, password: "wrong-password" },
          headers: { "x-real-ip": "198.51.100.99" },
        }),
      );
      assert.equal(res.status, 401);
    }

    const blocked = await loginRoute.POST(
      makeLoginRequest({
        body: { username: MOCK_USER, password: MOCK_PASSWORD },
        headers: { "x-real-ip": "198.51.100.99" },
      }),
    );

    assert.equal(blocked.status, 429);
    const json = await blocked.json();
    assert.equal(json.error, "ADMIN_RATE_LIMITED");
    assert.ok(Number(blocked.headers.get("retry-after")) >= 1);
  });
});

await run("successful login clears accumulated failure counters", async () => {
  await withIsolatedTestEnv({ JV_TRUSTED_PROXY: "1" }, async () => {
    for (let i = 0; i < 4; i += 1) {
      const fail = await loginRoute.POST(
        makeLoginRequest({
          body: { username: MOCK_USER, password: "wrong-password" },
          headers: { "x-real-ip": "203.0.113.77" },
        }),
      );
      assert.equal(fail.status, 401);
    }

    assert.deepEqual(limit.getAdminRateLimitState(), {
      ipKeys: 1,
      usernameKeys: 1,
    });

    const okRes = await loginRoute.POST(
      makeLoginRequest({
        body: { username: MOCK_USER, password: MOCK_PASSWORD },
        headers: { "x-real-ip": "203.0.113.77" },
      }),
    );
    assert.equal(okRes.status, 200);
    assert.deepEqual(limit.getAdminRateLimitState(), {
      ipKeys: 0,
      usernameKeys: 0,
    });
  });
});

// -----------------------------------------------------------------------------
// 4. Input validation, Content-Type, malformed JSON & oversized bodies
// -----------------------------------------------------------------------------

await run("missing, malformed, wrong-type, non-JSON, or out-of-range login inputs fail with 400", async () => {
  await withIsolatedTestEnv({}, async () => {
    const invalidBodies = [
      null,
      [],
      "string-payload",
      42,
      {},
      { username: MOCK_USER },
      { password: MOCK_PASSWORD },
      { username: "", password: MOCK_PASSWORD },
      { username: MOCK_USER, password: "" },
      { username: 123, password: MOCK_PASSWORD },
      { username: MOCK_USER, password: ["array"] },
      { username: "u".repeat(201), password: MOCK_PASSWORD },
      { username: MOCK_USER, password: "p".repeat(201) },
    ];

    for (const badBody of invalidBodies) {
      const res = await loginRoute.POST(
        makeLoginRequest({ rawBody: JSON.stringify(badBody) }),
      );
      assert.equal(res.status, 400, `expected 400 for ${JSON.stringify(badBody)}`);
      assert.equal(res.headers.get("set-cookie"), null);
      const json = await res.json();
      assert.deepEqual(json, { ok: false, error: "ADMIN_INVALID_INPUT" });
    }

    // Malformed raw JSON syntax
    const badJsonRes = await loginRoute.POST(
      makeLoginRequest({ rawBody: '{"username": "unterminated' }),
    );
    assert.equal(badJsonRes.status, 400);
    assert.deepEqual(await badJsonRes.json(), {
      ok: false,
      error: "ADMIN_INVALID_INPUT",
    });

    // Empty body
    const emptyRes = await loginRoute.POST(
      makeLoginRequest({ body: null }),
    );
    assert.equal(emptyRes.status, 400);
    assert.deepEqual(await emptyRes.json(), {
      ok: false,
      error: "ADMIN_INVALID_INPUT",
    });

    // Non-JSON Content-Type -> 400 ADMIN_INVALID_INPUT
    for (const contentType of [null, "text/plain", "application/x-www-form-urlencoded"]) {
      const res = await loginRoute.POST(
        makeLoginRequest({
          contentType,
          rawBody: JSON.stringify({ username: MOCK_USER, password: MOCK_PASSWORD }),
        }),
      );
      assert.equal(res.status, 400);
      assert.deepEqual(await res.json(), {
        ok: false,
        error: "ADMIN_INVALID_INPUT",
      });
    }

    // Invalid UTF-8 byte sequence -> 400 ADMIN_INVALID_INPUT
    const invalidUtf8Req = new Request(`${MOCK_TRUSTED_ORIGIN}/api/admin/login`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin: MOCK_TRUSTED_ORIGIN,
      },
      body: new Uint8Array([0xff, 0xfe, 0xfd]),
    });
    const invalidUtf8Res = await loginRoute.POST(invalidUtf8Req);
    assert.equal(invalidUtf8Res.status, 400);
    assert.deepEqual(await invalidUtf8Res.json(), {
      ok: false,
      error: "ADMIN_INVALID_INPUT",
    });
  });
});

await run("oversized request body is rejected with 413 (both Content-Length and chunked stream)", async () => {
  await withIsolatedTestEnv({}, async () => {
    const largeString = JSON.stringify({
      username: MOCK_USER,
      password: MOCK_PASSWORD,
      padding: "x".repeat(http.ADMIN_MAX_BODY_BYTES + 256),
    });

    // 1. Standard request with oversized payload + declared Content-Length
    const resDeclared = await loginRoute.POST(
      makeLoginRequest({
        rawBody: largeString,
        headers: { "content-length": String(Buffer.byteLength(largeString)) },
      }),
    );
    assert.equal(resDeclared.status, 413);
    assert.deepEqual(await resDeclared.json(), {
      ok: false,
      error: "ADMIN_BODY_TOO_LARGE",
    });

    // 2. Streaming body WITHOUT Content-Length exceeding ADMIN_MAX_BODY_BYTES across chunks
    let extraChunksRead = 0;
    const stream = new ReadableStream({
      pull(controller) {
        extraChunksRead += 1;
        controller.enqueue(new Uint8Array(2048).fill(0x61));
        if (extraChunksRead >= 10) {
          controller.close();
        }
      },
    });

    const streamReq = new Request(`${MOCK_TRUSTED_ORIGIN}/api/admin/login`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin: MOCK_TRUSTED_ORIGIN,
      },
      body: stream,
      duplex: "half",
    });

    const resStream = await loginRoute.POST(streamReq);
    assert.equal(resStream.status, 413);
    assert.deepEqual(await resStream.json(), {
      ok: false,
      error: "ADMIN_BODY_TOO_LARGE",
    });
    // Ensure stream reading aborted as soon as limit (4096 bytes -> 3rd 2048-byte chunk) was exceeded
    assert.ok(
      extraChunksRead <= 4,
      `expected stream reader to abort early, but read ${extraChunksRead} chunks`,
    );
  });
});

// -----------------------------------------------------------------------------
// 5. Origin & CSRF protection on Login and Logout
// -----------------------------------------------------------------------------

await run("login rejects untrusted, malformed, missing, or cross-site Origins with 403", async () => {
  await withIsolatedTestEnv({}, async () => {
    const rejectedCases = [
      { origin: "https://attacker.example", fetchSite: undefined },
      { origin: "http://admin.jerseyvalley.test", fetchSite: undefined },
      { origin: `${MOCK_TRUSTED_ORIGIN}/extra-path`, fetchSite: undefined },
      { origin: "null", fetchSite: undefined },
      { origin: null, fetchSite: undefined },
      { origin: null, fetchSite: "cross-site" },
    ];

    for (const testCase of rejectedCases) {
      const res = await loginRoute.POST(makeLoginRequest(testCase));
      assert.equal(res.status, 403);
      assert.equal(res.headers.get("set-cookie"), null);
      assert.deepEqual(await res.json(), {
        ok: false,
        error: "ADMIN_CSRF_REJECTED",
      });
    }

    // Sec-Fetch-Site: same-origin is also rejected with 403 when Origin header is omitted (JV-AUD-002)
    const sameOriginRes = await loginRoute.POST(
      makeLoginRequest({ origin: null, fetchSite: "same-origin" }),
    );
    assert.equal(sameOriginRes.status, 403);
    assert.equal(sameOriginRes.headers.get("set-cookie"), null);
    assert.deepEqual(await sameOriginRes.json(), {
      ok: false,
      error: "ADMIN_CSRF_REJECTED",
    });
  });
});

await run("logout validates Origin and is idempotent with or without a session cookie", async () => {
  await withIsolatedTestEnv({}, async () => {
    // Rejected origin on logout -> 403, no Set-Cookie
    const badOriginRes = await logoutRoute.POST(
      makeLogoutRequest({ origin: "https://evil.example" }),
    );
    assert.equal(badOriginRes.status, 403);
    assert.equal(badOriginRes.headers.get("set-cookie"), null);
    assert.deepEqual(await badOriginRes.json(), {
      ok: false,
      error: "ADMIN_CSRF_REJECTED",
    });

    // Missing origin & missing Sec-Fetch-Site -> 403
    const missingOriginRes = await logoutRoute.POST(
      makeLogoutRequest({ origin: null }),
    );
    assert.equal(missingOriginRes.status, 403);

    // Valid origin WITHOUT any session cookie -> 200 + cleared cookie
    const firstLogout = await logoutRoute.POST(makeLogoutRequest());
    assert.equal(firstLogout.status, 200);
    assertStandardSecurityHeaders(firstLogout);
    assert.deepEqual(await firstLogout.json(), { ok: true });

    const clearHeader1 = firstLogout.headers.get("set-cookie");
    assert.ok(clearHeader1);
    assert.match(clearHeader1, /^jv_admin_session=;/);
    assert.match(clearHeader1, /Max-Age=0/);
    assert.match(clearHeader1, /Expires=Thu, 01 Jan 1970 00:00:00 GMT/);
    assert.match(clearHeader1, /HttpOnly/);
    assert.match(clearHeader1, /SameSite=Strict/);
    assert.match(clearHeader1, /Path=\//);
    assert.match(clearHeader1, /Secure/);

    // Valid origin WITH an active or garbage cookie -> identical 200 + cleared cookie
    const secondLogout = await logoutRoute.POST(
      makeLogoutRequest({ cookie: "jv_admin_session=tampered.value.here" }),
    );
    assert.equal(secondLogout.status, 200);
    assert.deepEqual(await secondLogout.json(), { ok: true });
    assert.equal(secondLogout.headers.get("set-cookie"), clearHeader1);
  });
});

// -----------------------------------------------------------------------------
// 6. Session endpoint: valid, missing, expired, tampered & end-to-end flow
// -----------------------------------------------------------------------------

await run("GET /api/admin/session returns minimal status for valid, missing, expired, tampered, and rotated cookies", async () => {
  await withIsolatedTestEnv({}, async () => {
    // 1. Without cookie -> 401 { authenticated: false }
    const unauthRes = await sessionRoute.GET(makeSessionRequest());
    const unauthText = await unauthRes.text();
    const unauthJson = JSON.parse(unauthText);
    assert.equal(unauthRes.status, 401);
    assertStandardSecurityHeaders(unauthRes);
    assert.deepEqual(unauthJson, { authenticated: false });
    assertNoSecretLeakage(unauthJson, unauthText);

    // 2. Login -> extract cookie -> GET /api/admin/session -> 200 { authenticated: true }
    const loginRes = await loginRoute.POST(makeLoginRequest());
    const setCookie = loginRes.headers.get("set-cookie");
    const token = extractTokenFromSetCookie(setCookie);

    const authRes = await sessionRoute.GET(
      makeSessionRequest({ cookie: `${session.ADMIN_SESSION_COOKIE}=${token}` }),
    );
    const authText = await authRes.text();
    const authJson = JSON.parse(authText);
    assert.equal(authRes.status, 200);
    assertStandardSecurityHeaders(authRes);
    // Strict minimal response: no username, no exp, no token
    assert.deepEqual(authJson, { authenticated: true });
    assert.equal(authText.includes(MOCK_USER), false);
    assertNoSecretLeakage(authJson, authText, token);

    // 3. Expired session cookie -> 401 { authenticated: false }
    const nowSec = Math.floor(Date.now() / 1000);
    const expiredPayload = Buffer.from(
      JSON.stringify({
        sub: MOCK_USER,
        iat: nowSec - 7200,
        exp: nowSec - 10,
        jti: "b".repeat(24),
      }),
    ).toString("base64url");
    const expiredSig = createHmac("sha256", MOCK_SIGNING_SECRET)
      .update(expiredPayload)
      .digest("base64url");
    const expiredToken = `v1.${expiredPayload}.${expiredSig}`;

    const expiredRes = await sessionRoute.GET(
      makeSessionRequest({
        cookie: `${session.ADMIN_SESSION_COOKIE}=${expiredToken}`,
      }),
    );
    assert.equal(expiredRes.status, 401);
    assert.deepEqual(await expiredRes.json(), { authenticated: false });

    // 4. Tampered signature -> 401 { authenticated: false }
    const parts = token.split(".");
    const tamperedToken = `${parts[0]}.${parts[1]}.${"Z".repeat(parts[2].length)}`;
    const tamperedRes = await sessionRoute.GET(
      makeSessionRequest({
        cookie: `${session.ADMIN_SESSION_COOKIE}=${tamperedToken}`,
      }),
    );
    assert.equal(tamperedRes.status, 401);
    assert.deepEqual(await tamperedRes.json(), { authenticated: false });

    // 5. Token signed for different username -> 401 { authenticated: false }
    const otherUserToken = session.createAdminSessionToken({
      username: "other-operator",
      signingKey: MOCK_SIGNING_SECRET,
    });
    const otherUserRes = await sessionRoute.GET(
      makeSessionRequest({
        cookie: `${session.ADMIN_SESSION_COOKIE}=${otherUserToken}`,
      }),
    );
    assert.equal(otherUserRes.status, 401);
    assert.deepEqual(await otherUserRes.json(), { authenticated: false });

    // 6. Token signed with rotated/old signing secret -> 401 { authenticated: false }
    const oldSecretToken = session.createAdminSessionToken({
      username: MOCK_USER,
      signingKey: "old-secret-that-was-rotated-away-1234567890",
    });
    const rotatedRes = await sessionRoute.GET(
      makeSessionRequest({
        cookie: `${session.ADMIN_SESSION_COOKIE}=${oldSecretToken}`,
      }),
    );
    assert.equal(rotatedRes.status, 401);
    assert.deepEqual(await rotatedRes.json(), { authenticated: false });
  });
});

// -----------------------------------------------------------------------------
// 7. Missing or invalid configuration fails closed (503) across all routes
// -----------------------------------------------------------------------------

await run("missing or insecure Admin configuration fails closed with 503 across login, logout, and session", async () => {
  const misconfiguredEnvs = [
    { ADMIN_USERNAME: "" },
    { ADMIN_PASSWORD_HASH: "" },
    { ADMIN_PASSWORD_HASH: "invalid-verifier-format" },
    { ADMIN_SESSION_SECRET: "too-short" },
    { ADMIN_TRUSTED_ORIGIN: "" },
    { NODE_ENV: "production", ADMIN_TRUSTED_ORIGIN: "http://insecure.example" },
  ];

  for (const envOverride of misconfiguredEnvs) {
    await withIsolatedTestEnv(envOverride, async () => {
      const loginRes = await loginRoute.POST(makeLoginRequest());
      const loginText = await loginRes.text();
      const loginJson = JSON.parse(loginText);
      assert.equal(loginRes.status, 503);
      assert.equal(loginRes.headers.get("set-cookie"), null);
      assert.deepEqual(loginJson, {
        ok: false,
        error: "ADMIN_NOT_CONFIGURED",
      });
      assertNoSecretLeakage(loginJson, loginText);

      const logoutRes = await logoutRoute.POST(makeLogoutRequest());
      const logoutText = await logoutRes.text();
      const logoutJson = JSON.parse(logoutText);
      assert.equal(logoutRes.status, 503);
      assert.equal(logoutRes.headers.get("set-cookie"), null);
      assert.deepEqual(logoutJson, {
        ok: false,
        error: "ADMIN_NOT_CONFIGURED",
      });
      assertNoSecretLeakage(logoutJson, logoutText);

      const sessionRes = await sessionRoute.GET(makeSessionRequest());
      const sessionText = await sessionRes.text();
      const sessionJson = JSON.parse(sessionText);
      assert.equal(sessionRes.status, 503);
      assert.deepEqual(sessionJson, {
        authenticated: false,
        error: "ADMIN_NOT_CONFIGURED",
      });
      assertNoSecretLeakage(sessionJson, sessionText);
    });
  }
});

// -----------------------------------------------------------------------------
// 8. Static verification of credential generator parameters (without executing it)
// -----------------------------------------------------------------------------

await run("credential generator source matches approved scrypt policy and serialization format", async () => {
  await withIsolatedTestEnv({}, async () => {
    const generatorSource = readFileSync(
      path.join(process.cwd(), "scripts/admin/create-credential.mjs"),
      "utf8",
    );

    assert.match(generatorSource, /const SCRYPT_N = 16_384;/);
    assert.match(generatorSource, /const SCRYPT_R = 8;/);
    assert.match(generatorSource, /const SCRYPT_P = 1;/);
    assert.match(generatorSource, /const SCRYPT_MAX_MEM = 64 \* 1024 \* 1024;/);
    assert.match(generatorSource, /const SALT_BYTES = 16;/);
    assert.match(generatorSource, /const KEY_BYTES = 64;/);
    assert.match(generatorSource, /const SIGNING_BYTES = 32;/);

    // Confirm policy constants align with config.SCRYPT_POLICY
    assert.equal(16 * 2, config.SCRYPT_POLICY.saltHexLength);
    assert.equal(64 * 2, config.SCRYPT_POLICY.derivedHexLength);
    assert.equal(64 * 1024 * 1024, config.SCRYPT_POLICY.maxMemoryBytes);
  });
});

summary();
