
/**
 * PHASE 7 — Admin authentication core
 *
 * Covers:
 * - Session validation, expiry, malformed tokens and signing-key rotation.
 * - Cookie/token lifetime invariants.
 * - Scrypt stored-value policy.
 * - Trusted-origin HTTPS and strict origin parsing.
 * - Fail-closed configuration and admin request guards.
 * - Login rate-limit boundaries and memory bounds.
 * - Explicit proxy trust, including Vercel's untrusted default.
 *
 * No network, database, filesystem writes or deployment actions.
 * Environment changes are temporary and restored after each test.
 */

import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { createRunner } from "./harness.mjs";

const config = await import("@/lib/server/admin/config");
const values = await import("@/lib/server/admin/values");
const session = await import("@/lib/server/admin/session");
const guard = await import("@/lib/server/admin/guard");
const limit = await import("@/lib/server/admin/rate-limit");

const { run, summary } = (() => {
  const runner = createRunner();
  return {
    run: runner.test,
    summary: () => runner.summary("Phase 7 auth"),
  };
})();

// -----------------------------------------------------------------------------
// Test configuration
// -----------------------------------------------------------------------------

const ADMIN_USER = "owner-test";
const SIGNING_KEY = "k".repeat(48);
const TRUSTED_ORIGIN = "https://admin.jerseyvalley.test";

const ENV_KEYS = [
  "ADMIN_USERNAME",
  "ADMIN_PASSWORD_HASH",
  "ADMIN_SESSION_SECRET",
  "ADMIN_TRUSTED_ORIGIN",
  "ADMIN_WRITES_ENABLED",
];

const RAW = "test-only-candidate-value";
const STORED = values.deriveStoredValue(RAW);

const NOW = Date.UTC(2026, 0, 15, 12, 0, 0);
const NOW_SECONDS = Math.floor(NOW / 1000);

function withAdminEnv(overrides = {}) {
  const previous = {};

  for (const key of ENV_KEYS) {
    previous[key] = process.env[key];
  }

  const merged = {
    ADMIN_USERNAME: ADMIN_USER,
    ADMIN_PASSWORD_HASH: STORED,
    ADMIN_SESSION_SECRET: SIGNING_KEY,
    ADMIN_TRUSTED_ORIGIN: TRUSTED_ORIGIN,
    ADMIN_WRITES_ENABLED: "",
    ...overrides,
  };

  for (const key of ENV_KEYS) {
    if (merged[key] === undefined) {
      delete process.env[key];
    } else {
      process.env[key] = merged[key];
    }
  }

  return () => {
    for (const key of ENV_KEYS) {
      if (previous[key] === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = previous[key];
      }
    }
  };
}

async function withEnvVars(vars, fn) {
  const previous = {};

  for (const [key, value] of Object.entries(vars)) {
    previous[key] = process.env[key];

    if (value === undefined) {
      delete process.env[key];
    } else {
      process.env[key] = value;
    }
  }

  try {
    return await fn();
  } finally {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = value;
      }
    }
  }
}

function signPayload(payload, key = SIGNING_KEY) {
  const payloadPart = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const signature = createHmac("sha256", key)
    .update(payloadPart)
    .digest("base64url");

  return `v1.${payloadPart}.${signature}`;
}

function payload(overrides = {}) {
  return {
    sub: ADMIN_USER,
    iat: NOW_SECONDS,
    exp: NOW_SECONDS + 3600,
    jti: "a".repeat(24),
    ...overrides,
  };
}

function adminRequest({
  method = "GET",
  origin,
  fetchSite,
  cookie,
} = {}) {
  const headers = new Headers();

  if (origin) headers.set("origin", origin);
  if (fetchSite) headers.set("sec-fetch-site", fetchSite);
  if (cookie) headers.set("cookie", `jv_admin_session=${cookie}`);

  return new Request(
    "https://admin.jerseyvalley.test/api/admin/probe",
    { method, headers },
  );
}

function tokenFor(username = ADMIN_USER) {
  return session.createAdminSessionToken({
    username,
    signingKey: SIGNING_KEY,
  });
}

// -----------------------------------------------------------------------------
// Session validation
// -----------------------------------------------------------------------------

await run("valid session verifies and carries the subject", async () => {
  const token = session.createAdminSessionToken({
    username: ADMIN_USER,
    signingKey: SIGNING_KEY,
    now: NOW,
  });

  const result = session.verifyAdminSessionToken(token, SIGNING_KEY, NOW);

  assert.equal(result.ok, true);
  assert.equal(result.session.sub, ADMIN_USER);
  assert.equal(
    result.session.exp - result.session.iat,
    session.DEFAULT_SESSION_TTL_SECONDS,
  );
});

await run("session lifetime is capped at 8 hours", async () => {
  assert.equal(session.MAX_SESSION_LIFETIME_SECONDS, 28800);

  assert.throws(
    () =>
      session.createAdminSessionToken({
        username: ADMIN_USER,
        signingKey: SIGNING_KEY,
        now: NOW,
        ttlSeconds: 28801,
      }),
    /lifetime/i,
  );
});

await run("expired session is rejected", async () => {
  const token = signPayload(
    payload({
      iat: NOW_SECONDS - 7200,
      exp: NOW_SECONDS - 60,
    }),
  );

  assert.deepEqual(
    session.verifyAdminSessionToken(token, SIGNING_KEY, NOW),
    { ok: false, reason: "expired" },
  );
});

await run("future-issued session is rejected", async () => {
  const future = NOW_SECONDS + 600;

  const token = signPayload(
    payload({
      iat: future,
      exp: future + 3600,
    }),
  );

  assert.deepEqual(
    session.verifyAdminSessionToken(token, SIGNING_KEY, NOW),
    { ok: false, reason: "not_yet_valid" },
  );
});

await run("exp <= iat is rejected as inconsistent", async () => {
  const token = signPayload(
    payload({
      iat: NOW_SECONDS,
      exp: NOW_SECONDS,
    }),
  );

  assert.deepEqual(
    session.verifyAdminSessionToken(token, SIGNING_KEY, NOW),
    { ok: false, reason: "inconsistent" },
  );
});

await run("exp beyond the 8-hour cap is rejected", async () => {
  const token = signPayload(
    payload({
      iat: NOW_SECONDS,
      exp: NOW_SECONDS + 86400,
    }),
  );

  assert.deepEqual(
    session.verifyAdminSessionToken(token, SIGNING_KEY, NOW),
    { ok: false, reason: "inconsistent" },
  );
});

await run("oversized token is rejected before parsing", async () => {
  const token =
    "v1." +
    "a".repeat(session.MAX_SESSION_TOKEN_LENGTH) +
    ".sig";

  assert.deepEqual(
    session.verifyAdminSessionToken(token, SIGNING_KEY, NOW),
    { ok: false, reason: "malformed" },
  );
});

await run("malformed Base64URL is rejected", async () => {
  const [, payloadPart, signaturePart] = tokenFor().split(".");

  const rejected = [
    `v1.${payloadPart}=.${signaturePart}`,
    `v1.${payloadPart}!.${signaturePart}`,
    `v1.${payloadPart}@.${signaturePart}`,
    "v1..signature",
    "v1.only-two-parts",
    `v2.${payloadPart}.${signaturePart}`,
  ];

  for (const bad of rejected) {
    const result = session.verifyAdminSessionToken(
      bad,
      SIGNING_KEY,
      NOW,
    );

    assert.equal(result.ok, false, `accepted malformed token: ${bad}`);
    assert.ok(
      ["malformed", "unsupported_version", "bad_signature"].includes(result.reason),
    );
  }
});

await run("non-canonical Base64URL payload is rejected", async () => {
  const payloadPart = Buffer.from(JSON.stringify(payload())).toString(
    "base64url",
  );

  const signature = createHmac("sha256", SIGNING_KEY)
    .update(payloadPart)
    .digest("base64url");

  const lastChar = payloadPart.charCodeAt(payloadPart.length - 1);
  const nonCanonical =
    payloadPart.slice(0, -1) +
    String.fromCharCode(lastChar + 1);

  const result = session.verifyAdminSessionToken(
    `v1.${nonCanonical}.${signature}`,
    SIGNING_KEY,
    NOW,
  );

  assert.equal(result.ok, false);
});

await run("tampered signature is rejected", async () => {
  const parts = tokenFor().split(".");
  const tampered = `${parts[0]}.${parts[1]}.${"A".repeat(parts[2].length)}`;

  assert.deepEqual(
    session.verifyAdminSessionToken(tampered, SIGNING_KEY, NOW),
    { ok: false, reason: "bad_signature" },
  );
});

await run("payload with unexpected keys is rejected", async () => {
  const token = signPayload({
    ...payload(),
    role: "super",
  });

  assert.deepEqual(
    session.verifyAdminSessionToken(token, SIGNING_KEY, NOW),
    { ok: false, reason: "malformed" },
  );
});

await run("rotating the signing key invalidates existing sessions", async () => {
  assert.deepEqual(
    session.verifyAdminSessionToken(
      tokenFor(),
      "r".repeat(48),
      NOW,
    ),
    { ok: false, reason: "bad_signature" },
  );
});

// -----------------------------------------------------------------------------
// Cookie / token lifetime invariant
// -----------------------------------------------------------------------------

await run("cookie Max-Age is derived from the token's real expiry", async () => {
  const pair = session.createAdminSessionCookie({
    username: ADMIN_USER,
    signingKey: SIGNING_KEY,
    now: NOW,
  });

  assert.match(pair.cookie, /Max-Age=28800/);
  assert.equal(
    pair.expiresAt,
    NOW_SECONDS + session.MAX_SESSION_LIFETIME_SECONDS,
  );

  const verified = session.verifyAdminSessionToken(
    pair.token,
    SIGNING_KEY,
    NOW,
  );

  assert.equal(verified.ok, true);
  assert.equal(verified.session.exp, pair.expiresAt);
});

await run("10-minute token receives a 10-minute cookie, never 8 hours", async () => {
  const pair = session.createAdminSessionCookie({
    username: ADMIN_USER,
    signingKey: SIGNING_KEY,
    now: NOW,
    ttlSeconds: 600,
  });

  assert.match(pair.cookie, /Max-Age=600/);
  assert.equal(pair.cookie.includes("Max-Age=28800"), false);
  assert.equal(pair.expiresAt - NOW_SECONDS, 600);

  const shortToken = session.createAdminSessionToken({
    username: ADMIN_USER,
    signingKey: SIGNING_KEY,
    now: NOW,
    ttlSeconds: 600,
  });

  const derived = session.buildAdminSessionCookieForToken(
    shortToken,
    SIGNING_KEY,
    NOW,
  );

  assert.match(derived, /Max-Age=600/);
  assert.equal(derived.includes("Max-Age=28800"), false);

  // A numeric lifetime cannot be substituted for the signing key.
  assert.throws(
    () =>
      session.buildAdminSessionCookieForToken(
        shortToken,
        28800,
        NOW,
      ),
  );
});

await run("cookie Max-Age shrinks as the token ages", async () => {
  const token = session.createAdminSessionToken({
    username: ADMIN_USER,
    signingKey: SIGNING_KEY,
    now: NOW,
    ttlSeconds: 600,
  });

  assert.match(
    session.buildAdminSessionCookieForToken(token, SIGNING_KEY, NOW),
    /Max-Age=600/,
  );

  assert.match(
    session.buildAdminSessionCookieForToken(
      token,
      SIGNING_KEY,
      NOW + 300 * 1000,
    ),
    /Max-Age=300/,
  );
});

await run("no cookie is produced for an expired or foreign token", async () => {
  const token = session.createAdminSessionToken({
    username: ADMIN_USER,
    signingKey: SIGNING_KEY,
    now: NOW,
    ttlSeconds: 600,
  });

  assert.throws(
    () =>
      session.buildAdminSessionCookieForToken(
        token,
        SIGNING_KEY,
        NOW + 601 * 1000,
      ),
    /expired|invalid session/i,
  );

  assert.throws(
    () =>
      session.buildAdminSessionCookieForToken(
        token,
        "z".repeat(48),
        NOW,
      ),
    /invalid session/i,
  );
});

await run("issuance API cannot request a cookie longer than the cap", async () => {
  assert.throws(
    () =>
      session.createAdminSessionCookie({
        username: ADMIN_USER,
        signingKey: SIGNING_KEY,
        now: NOW,
        ttlSeconds: 28801,
      }),
    /lifetime/i,
  );

  assert.throws(
    () =>
      session.createAdminSessionCookie({
        username: ADMIN_USER,
        signingKey: SIGNING_KEY,
        now: NOW,
        ttlSeconds: 0,
      }),
    /lifetime/i,
  );
});

await run("cleared cookie expires immediately and keeps hardening flags", async () => {
  const cleared = session.buildClearedAdminSessionCookie();

  assert.match(cleared, /Max-Age=0/);
  assert.match(cleared, /HttpOnly/);
  assert.match(cleared, /SameSite=Strict/);
  assert.match(cleared, /Path=\//);
});

// -----------------------------------------------------------------------------
// Stored-value policy
// -----------------------------------------------------------------------------

await run("approved parameters produce a policy-compliant value", async () => {
  assert.equal(config.parseStoredValue(STORED) !== null, true);
  assert.equal(config.isStoredValueFormat(STORED), true);
  assert.equal(STORED.split("$")[1], "16384");
});

await run("correct candidate verifies, wrong candidate does not", async () => {
  assert.equal(values.verifyStoredValue(RAW, STORED), true);
  assert.equal(
    values.verifyStoredValue("wrong-candidate-value", STORED),
    false,
  );
});

await run("unsupported scrypt parameters are rejected before derivation", async () => {
  const { salt, derived } = config.parseStoredValue(STORED);

  const rejected = [
    `scrypt$2$8$1$${salt}$${derived}`,
    `scrypt$3000000$8$1$${salt}$${derived}`,
    `scrypt$16383$8$1$${salt}$${derived}`,
    `scrypt$16384$1$1$${salt}$${derived}`,
    `scrypt$16384$64$1$${salt}$${derived}`,
    `scrypt$16384$8$8$${salt}$${derived}`,
    `scrypt$1048576$32$4$${salt}$${derived}`,
  ];

  for (const value of rejected) {
    assert.equal(
      config.parseStoredValue(value),
      null,
      `accepted params: ${value}`,
    );

    assert.equal(values.verifyStoredValue(RAW, value), false);
  }
});

await run("invalid salt and derived-key lengths are rejected", async () => {
  const salt = "a".repeat(32);
  const derived = "b".repeat(128);

  const rejected = [
    `scrypt$16384$8$1$${"a".repeat(16)}$${derived}`,
    `scrypt$16384$8$1$${"a".repeat(64)}$${derived}`,
    `scrypt$16384$8$1$${salt}$${"b".repeat(64)}`,
    `scrypt$16384$8$1$${salt}$${"b".repeat(256)}`,
    `scrypt$16384$8$1$${"A".repeat(32)}$${derived}`,
  ];

  for (const value of rejected) {
    assert.equal(
      config.parseStoredValue(value),
      null,
      `accepted length: ${value}`,
    );

    assert.equal(values.verifyStoredValue(RAW, value), false);
  }
});

// -----------------------------------------------------------------------------
// Trusted origins: scheme policy
// -----------------------------------------------------------------------------

await run("production rejects http:// trusted origins", async () => {
  await withEnvVars(
    {
      NODE_ENV: "production",
      ADMIN_TRUSTED_ORIGIN: "http://admin.jerseyvalley.test",
    },
    () => {
      const result = config.getTrustedOrigins();

      assert.equal(result.requireHttps, true);
      assert.deepEqual(result.origins, []);
      assert.equal(result.insecureCount, 1);
      assert.equal(config.isAdminConfigured(), false);

      assert.match(
        config.getAdminConfigErrors().join(" | "),
        /non-HTTPS/,
      );
    },
  );
});

await run("development accepts http:// trusted origins", async () => {
  await withEnvVars(
    {
      NODE_ENV: "development",
      ADMIN_TRUSTED_ORIGIN: "http://localhost:3000",
    },
    () => {
      const result = config.getTrustedOrigins();

      assert.equal(result.requireHttps, false);
      assert.deepEqual(result.origins, ["http://localhost:3000"]);
      assert.equal(result.insecureCount, 0);
    },
  );
});

await run("explicit ports are preserved", async () => {
  await withEnvVars(
    {
      NODE_ENV: "production",
      ADMIN_TRUSTED_ORIGIN: "https://admin.jerseyvalley.test:8443",
    },
    () => {
      assert.deepEqual(
        config.getTrustedOrigins().origins,
        ["https://admin.jerseyvalley.test:8443"],
      );
    },
  );
});

await run("trusted-origin entries with paths, queries, fragments or credentials are rejected", async () => {
  await withEnvVars(
    {
      NODE_ENV: "production",
      ADMIN_TRUSTED_ORIGIN: [
        "https://admin.jerseyvalley.test/path",
        "https://admin.jerseyvalley.test/?a=1",
        "https://admin.jerseyvalley.test/#frag",
        "https://user:pw@admin.jerseyvalley.test",
        "not-a-url",
      ].join(","),
    },
    () => {
      const result = config.getTrustedOrigins();

      assert.deepEqual(result.origins, []);
      assert.equal(result.invalidCount, 5);
      assert.equal(config.isAdminConfigured(), false);
    },
  );
});

// -----------------------------------------------------------------------------
// Configuration fail-closed
// -----------------------------------------------------------------------------

await run("missing configuration fails closed with 503", async () => {
  const restore = withAdminEnv({ ADMIN_TRUSTED_ORIGIN: "" });

  try {
    assert.equal(config.isAdminConfigured(), false);

    const result = guard.authenticateAdminToken("any-token");

    assert.equal(result.ok, false);
    assert.equal(result.status, 503);
    assert.equal(result.code, "ADMIN_NOT_CONFIGURED");
  } finally {
    restore();
  }
});

await run("configuration errors name settings without leaking values", async () => {
  const restore = withAdminEnv({
    ADMIN_PASSWORD_HASH: "",
    ADMIN_SESSION_SECRET: "short",
  });

  try {
    const text = config.getAdminConfigErrors().join(" | ");

    assert.match(text, /ADMIN_PASSWORD_HASH/);
    assert.match(text, /ADMIN_SESSION_SECRET/);
    assert.equal(text.includes(SIGNING_KEY), false);
    assert.equal(text.includes(STORED), false);
  } finally {
    restore();
  }
});

await run("admin writes are off unless explicitly enabled", async () => {
  const off = withAdminEnv({ ADMIN_WRITES_ENABLED: "" });

  try {
    assert.equal(config.areAdminWritesEnabled(), false);
  } finally {
    off();
  }

  const on = withAdminEnv({ ADMIN_WRITES_ENABLED: "true" });

  try {
    assert.equal(config.areAdminWritesEnabled(), true);
  } finally {
    on();
  }
});

// -----------------------------------------------------------------------------
// Request guard + CSRF/origin policy
// -----------------------------------------------------------------------------

await run("unauthenticated request is rejected with 401", async () => {
  const restore = withAdminEnv({});

  try {
    const result = guard.guardAdminRequest(adminRequest());

    assert.equal(result.ok, false);
    assert.equal(result.status, 401);
    assert.equal(result.detail, "cookie_missing");
  } finally {
    restore();
  }
});

await run("authenticated same-origin mutation is allowed", async () => {
  const restore = withAdminEnv({});

  try {
    const result = guard.guardAdminRequest(
      adminRequest({
        method: "POST",
        origin: TRUSTED_ORIGIN,
        cookie: tokenFor(),
      }),
      { mutation: true },
    );

    assert.equal(result.ok, true);
  } finally {
    restore();
  }
});

await run("origin mismatch is rejected with 403", async () => {
  const restore = withAdminEnv({});

  try {
    const rejectedOrigins = [
      "https://evil.example",
      "http://admin.jerseyvalley.test",
      "https://admin.jerseyvalley.test:8443",
    ];

    for (const origin of rejectedOrigins) {
      const result = guard.guardAdminRequest(
        adminRequest({
          method: "POST",
          origin,
          cookie: tokenFor(),
        }),
        { mutation: true },
      );

      assert.equal(result.ok, false, `accepted origin ${origin}`);
      assert.equal(result.status, 403);
      assert.equal(result.code, "ADMIN_CSRF_REJECTED");
      assert.equal(result.detail, "origin_mismatch");
    }
  } finally {
    restore();
  }
});

await run("Origin header with path, query, fragment or credentials is rejected", async () => {
  const restore = withAdminEnv({});

  try {
    const rejectedOrigins = [
      `${TRUSTED_ORIGIN}/admin`,
      `${TRUSTED_ORIGIN}/?next=1`,
      `${TRUSTED_ORIGIN}/#frag`,
      "https://user:pw@admin.jerseyvalley.test",
      "null",
    ];

    for (const origin of rejectedOrigins) {
      const result = guard.guardAdminRequest(
        adminRequest({
          method: "POST",
          origin,
          cookie: tokenFor(),
        }),
        { mutation: true },
      );

      assert.equal(result.ok, false, `accepted origin ${origin}`);
      assert.equal(result.status, 403);
      assert.equal(result.code, "ADMIN_CSRF_REJECTED");

      assert.ok(
        ["origin_malformed", "origin_mismatch"].includes(result.detail),
        `unexpected detail ${result.detail} for ${origin}`,
      );
    }
  } finally {
    restore();
  }
});

await run("missing origin signal is rejected with 403", async () => {
  const restore = withAdminEnv({});

  try {
    const result = guard.guardAdminRequest(
      adminRequest({
        method: "POST",
        cookie: tokenFor(),
      }),
      { mutation: true },
    );

    assert.equal(result.ok, false);
    assert.equal(result.status, 403);
    assert.equal(result.detail, "origin_missing");
  } finally {
    restore();
  }
});

await run("Sec-Fetch-Site same-origin is rejected with 403 when Origin is absent (JV-AUD-002)", async () => {
  const restore = withAdminEnv({});

  try {
    const sameOrigin = guard.guardAdminRequest(
      adminRequest({
        method: "POST",
        fetchSite: "same-origin",
        cookie: tokenFor(),
      }),
      { mutation: true },
    );

    assert.equal(sameOrigin.ok, false);
    assert.equal(sameOrigin.status, 403);
    assert.equal(sameOrigin.code, "ADMIN_CSRF_REJECTED");
    assert.equal(sameOrigin.detail, "origin_missing");

    const crossSite = guard.guardAdminRequest(
      adminRequest({
        method: "POST",
        fetchSite: "cross-site",
        cookie: tokenFor(),
      }),
      { mutation: true },
    );

    assert.equal(crossSite.ok, false);
    assert.equal(crossSite.status, 403);
  } finally {
    restore();
  }
});

await run("Host header is never used as the trusted origin", async () => {
  const restore = withAdminEnv({});

  try {
    const request = new Request(
      "https://admin.jerseyvalley.test/api/admin/probe",
      {
        method: "POST",
        headers: {
          host: "admin.jerseyvalley.test",
          origin: "https://admin.jerseyvalley.test.evil.example",
          cookie: `jv_admin_session=${tokenFor()}`,
        },
      },
    );

    const result = guard.guardAdminRequest(
      request,
      { mutation: true },
    );

    assert.equal(result.ok, false);
    assert.equal(result.status, 403);
    assert.equal(result.detail, "origin_mismatch");
  } finally {
    restore();
  }
});

await run("read (GET) requests do not require an origin signal", async () => {
  const restore = withAdminEnv({});

  try {
    assert.equal(
      guard.guardAdminRequest(
        adminRequest({ cookie: tokenFor() }),
      ).ok,
      true,
    );
  } finally {
    restore();
  }
});

await run("session for another subject is rejected", async () => {
  const restore = withAdminEnv({});

  try {
    const result = guard.guardAdminRequest(
      adminRequest({
        cookie: tokenFor("someone-else"),
      }),
    );

    assert.equal(result.ok, false);
    assert.equal(result.detail, "subject_mismatch");
  } finally {
    restore();
  }
});

// -----------------------------------------------------------------------------
// Rate limiting
// -----------------------------------------------------------------------------

await run("per-IP limit blocks exactly at the boundary", async () => {
  limit.resetAdminRateLimiters();

  const ip = "203.0.113.10";

  for (
    let attempt = 1;
    attempt <= limit.ADMIN_LOGIN_RATE_LIMIT.maxFailuresPerIp;
    attempt += 1
  ) {
    const before = limit.checkAdminLoginRateLimit({
      ip,
      username: ADMIN_USER,
      now: NOW,
    });

    assert.equal(before.allowed, true, `blocked early at attempt ${attempt}`);

    limit.recordAdminLoginFailure({
      ip,
      username: ADMIN_USER,
      now: NOW,
    });
  }

  const after = limit.checkAdminLoginRateLimit({
    ip,
    username: ADMIN_USER,
    now: NOW,
  });

  assert.equal(after.allowed, false);
  assert.equal(after.reason, "ip");
  assert.ok(after.retryAfterSeconds >= 1);
});

await run("per-username limit blocks across different IPs", async () => {
  limit.resetAdminRateLimiters();

  for (
    let i = 0;
    i < limit.ADMIN_LOGIN_RATE_LIMIT.maxFailuresPerUsername;
    i += 1
  ) {
    limit.recordAdminLoginFailure({
      ip: `198.51.100.${i + 1}`,
      username: ADMIN_USER,
      now: NOW,
    });
  }

  const verdict = limit.checkAdminLoginRateLimit({
    ip: "198.51.100.200",
    username: ADMIN_USER,
    now: NOW,
  });

  assert.equal(verdict.allowed, false);
  assert.equal(verdict.reason, "username");
});

await run("per-username limit applies when no IP identity is trusted", async () => {
  limit.resetAdminRateLimiters();

  for (
    let i = 0;
    i < limit.ADMIN_LOGIN_RATE_LIMIT.maxFailuresPerUsername;
    i += 1
  ) {
    limit.recordAdminLoginFailure({
      ip: null,
      username: ADMIN_USER,
      now: NOW,
    });
  }

  const verdict = limit.checkAdminLoginRateLimit({
    ip: null,
    username: ADMIN_USER,
    now: NOW,
  });

  assert.equal(verdict.allowed, false);
  assert.equal(verdict.reason, "username");
  assert.equal(limit.getAdminRateLimitState().ipKeys, 0);
});

await run("failures expire after the window", async () => {
  limit.resetAdminRateLimiters();

  const ip = "203.0.113.20";

  for (
    let i = 0;
    i < limit.ADMIN_LOGIN_RATE_LIMIT.maxFailuresPerIp;
    i += 1
  ) {
    limit.recordAdminLoginFailure({
      ip,
      username: ADMIN_USER,
      now: NOW,
    });
  }

  assert.equal(
    limit.checkAdminLoginRateLimit({
      ip,
      username: ADMIN_USER,
      now: NOW,
    }).allowed,
    false,
  );

  const later =
    NOW + limit.ADMIN_LOGIN_RATE_LIMIT.windowMs + 1000;

  assert.equal(
    limit.checkAdminLoginRateLimit({
      ip,
      username: ADMIN_USER,
      now: later,
    }).allowed,
    true,
  );
});

await run("successful login clears the counters", async () => {
  limit.resetAdminRateLimiters();

  const ip = "203.0.113.30";

  limit.recordAdminLoginFailure({
    ip,
    username: ADMIN_USER,
    now: NOW,
  });

  limit.clearAdminLoginFailures({
    ip,
    username: ADMIN_USER,
  });

  assert.deepEqual(
    limit.getAdminRateLimitState(),
    { ipKeys: 0, usernameKeys: 0 },
  );
});

await run("memory stays bounded under many unique keys", async () => {
  limit.resetAdminRateLimiters();

  for (let i = 0; i < 5000; i += 1) {
    limit.recordAdminLoginFailure({
      ip: `10.0.${Math.floor(i / 256)}.${i % 256}`,
      username: `user-${i}`,
      now: NOW,
    });
  }

  const state = limit.getAdminRateLimitState();

  assert.ok(
    state.ipKeys <= limit.ADMIN_LOGIN_RATE_LIMIT.maxTrackedKeys,
    `ip ${state.ipKeys}`,
  );

  assert.ok(
    state.usernameKeys <= limit.ADMIN_LOGIN_RATE_LIMIT.maxTrackedKeys,
    `username ${state.usernameKeys}`,
  );

  limit.resetAdminRateLimiters();
});

// -----------------------------------------------------------------------------
// Proxy header trust
// -----------------------------------------------------------------------------

await run("VERCEL=1 alone does not trust any forwarded header", async () => {
  await withEnvVars(
    {
      VERCEL: "1",
      JV_TRUSTED_PROXY: undefined,
    },
    () => {
      assert.equal(limit.resolveProxyTrust(), "none");

      const headerSets = [
        { "x-vercel-forwarded-for": "9.9.9.9" },
        { "x-forwarded-for": "1.2.3.4" },
        { "x-real-ip": "5.6.7.8" },
        {
          "x-vercel-forwarded-for": "9.9.9.9",
          "x-forwarded-for": "1.2.3.4",
          "x-real-ip": "5.6.7.8",
        },
      ];

      for (const headers of headerSets) {
        const request = new Request(
          "https://admin.jerseyvalley.test/x",
          { headers },
        );

        assert.deepEqual(
          limit.getAdminClientIdentity(request),
          {
            key: null,
            trusted: false,
            source: "none",
          },
        );
      }
    },
  );
});

await run("no forwarded header is trusted by default", async () => {
  await withEnvVars(
    {
      VERCEL: undefined,
      JV_TRUSTED_PROXY: undefined,
    },
    () => {
      const request = new Request(
        "https://admin.jerseyvalley.test/x",
        {
          headers: {
            "x-forwarded-for": "1.2.3.4",
            "x-real-ip": "5.6.7.8",
            "x-vercel-forwarded-for": "9.9.9.9",
          },
        },
      );

      assert.equal(limit.resolveProxyTrust(), "none");

      assert.deepEqual(
        limit.getAdminClientIdentity(request),
        {
          key: null,
          trusted: false,
          source: "none",
        },
      );
    },
  );
});

await run("identity resolution accepts no caller-supplied trust override", async () => {
  await withEnvVars(
    {
      VERCEL: undefined,
      JV_TRUSTED_PROXY: undefined,
    },
    async () => {
      assert.equal(limit.getAdminClientIdentity.length, 1);

      const request = new Request(
        "https://admin.jerseyvalley.test/x",
        {
          headers: {
            "x-real-ip": "5.6.7.8",
            "x-forwarded-for": "1.2.3.4",
          },
        },
      );

      const overrides = [
        "proxy",
        "vercel",
        true,
        1,
        { trust: "proxy" },
      ];

      for (const override of overrides) {
        assert.deepEqual(
          limit.getAdminClientIdentity(request, override),
          {
            key: null,
            trusted: false,
            source: "none",
          },
          `caller-supplied override "${String(override)}" enabled trust`,
        );
      }

      await withEnvVars(
        { JV_TRUSTED_PROXY: "1" },
        async () => {
          assert.deepEqual(
            limit.getAdminClientIdentity(request),
            {
              key: "5.6.7.8",
              trusted: true,
              source: "proxy-real-ip",
            },
          );
        },
      );

      assert.deepEqual(
        limit.getAdminClientIdentity(request),
        {
          key: null,
          trusted: false,
          source: "none",
        },
      );
    },
  );
});

await run("JV_TRUSTED_PROXY=1 uses x-real-ip, else the last forwarded hop", async () => {
  await withEnvVars(
    {
      VERCEL: undefined,
      JV_TRUSTED_PROXY: "1",
    },
    () => {
      assert.equal(limit.resolveProxyTrust(), "proxy");

      const realIp = new Request(
        "https://admin.jerseyvalley.test/x",
        {
          headers: {
            "x-real-ip": "5.6.7.8",
            "x-forwarded-for": "1.2.3.4",
          },
        },
      );

      assert.deepEqual(
        limit.getAdminClientIdentity(realIp),
        {
          key: "5.6.7.8",
          trusted: true,
          source: "proxy-real-ip",
        },
      );

      const forwarded = new Request(
        "https://admin.jerseyvalley.test/x",
        {
          headers: {
            "x-forwarded-for": "6.6.6.6, 198.51.100.7",
          },
        },
      );

      assert.deepEqual(
        limit.getAdminClientIdentity(forwarded),
        {
          key: "198.51.100.7",
          trusted: true,
          source: "proxy-forwarded",
        },
      );
    },
  );
});

await run("JV_TRUSTED_PROXY=1 still ignores x-vercel-forwarded-for", async () => {
  await withEnvVars(
    {
      VERCEL: "1",
      JV_TRUSTED_PROXY: "1",
    },
    () => {
      const request = new Request(
        "https://admin.jerseyvalley.test/x",
        {
          headers: {
            "x-vercel-forwarded-for": "9.9.9.9",
          },
        },
      );

      assert.deepEqual(
        limit.getAdminClientIdentity(request),
        {
          key: null,
          trusted: false,
          source: "none",
        },
      );
    },
  );
});

summary();
