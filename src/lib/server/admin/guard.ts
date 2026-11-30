
import "server-only";

import {
  getAdminConfig,
  isAdminConfigured,
} from "@/lib/server/admin/config";

import {
  readAdminSessionCookie,
  verifyAdminSessionToken,
} from "@/lib/server/admin/session";

export type AdminGuardFailure = {
  ok: false;
  status: 401 | 403 | 503;
  code: "ADMIN_NOT_CONFIGURED" | "ADMIN_UNAUTHORIZED" | "ADMIN_CSRF_REJECTED";
  detail: string;
};

export type AdminGuardSuccess = {
  ok: true;
  username: string;
};

export type AdminGuardResult =
  | AdminGuardSuccess
  | AdminGuardFailure;

export type AdminGuardOptions = {
  /**
   * Set true for state-changing requests (POST, PUT, PATCH, DELETE).
   * Mutations require a valid same-origin signal.
   */
  mutation?: boolean;
};

function failure(
  status: AdminGuardFailure["status"],
  code: AdminGuardFailure["code"],
  detail: string,
): AdminGuardFailure {
  return { ok: false, status, code, detail };
}

/**
 * Validates the Origin header as a bare HTTP(S) origin (`scheme://host[:port]`).
 *
 * Opaque ("null"), whitespace-padded, path-bearing (including trailing "/"),
 * query-bearing ("?"), fragment-bearing ("#"), credential-bearing ("@"), and
 * non-HTTP(S) values are rejected. Host / forwarded headers are never consulted.
 */
function parseRequestOrigin(
  rawOrigin: string,
): { ok: true; origin: string } | { ok: false; reason: "origin_malformed" } {
  if (
    rawOrigin.length === 0 ||
    rawOrigin !== rawOrigin.trim() ||
    !/^https?:\/\/[^/?#@\s]+$/i.test(rawOrigin)
  ) {
    return { ok: false, reason: "origin_malformed" };
  }

  let parsed: URL;

  try {
    parsed = new URL(rawOrigin);
  } catch {
    return { ok: false, reason: "origin_malformed" };
  }

  const isHttp = parsed.protocol === "http:";
  const isHttps = parsed.protocol === "https:";
  const cleanPath = parsed.pathname === "/" || parsed.pathname === "";
  const cleanRest =
    parsed.search.length === 0 &&
    parsed.hash.length === 0 &&
    parsed.username.length === 0 &&
    parsed.password.length === 0;

  if (!isHttp && !isHttps) {
    return { ok: false, reason: "origin_malformed" };
  }

  if (!cleanPath || !cleanRest) {
    return { ok: false, reason: "origin_malformed" };
  }

  return { ok: true, origin: parsed.origin };
}

/**
 * Resolves the origin the current request is addressed to, derived from the
 * `x-forwarded-host` / `host` header plus protocol. Represents the same-origin
 * target of the request — never a third-party domain an attacker controls.
 */
function getRequestOrigin(request: Request): string | null {
  const host =
    request.headers.get("x-forwarded-host") ?? request.headers.get("host");
  if (!host) return null;

  const proto =
    request.headers.get("x-forwarded-proto") ??
    (process.env.NODE_ENV === "production" ? "https" : "http");

  try {
    return new URL(`${proto}://${host}`).origin;
  } catch {
    return null;
  }
}

/**
 * Adds the `NEXT_PUBLIC_SITE_URL` origin plus its www / apex variant to the
 * accepted-origin set, so admin login works whether the site is reached at
 * `https://example.com` or `https://www.example.com`.
 */
function addSiteUrlOrigins(accepted: Set<string>): void {
  const siteUrl = process.env.NEXT_PUBLIC_SITE_URL?.trim();
  if (!siteUrl) return;

  try {
    const url = new URL(siteUrl);
    accepted.add(url.origin);

    const hostname = url.hostname.toLowerCase();
    const portPart = url.port ? `:${url.port}` : "";

    if (hostname.startsWith("www.")) {
      accepted.add(`${url.protocol}//${hostname.slice(4)}${portPart}`);
    } else {
      accepted.add(`${url.protocol}//www.${hostname}${portPart}`);
    }
  } catch {
    // Ignore a malformed NEXT_PUBLIC_SITE_URL — fail closed for this entry only.
  }
}

/**
 * Checks the Origin header for state-changing Admin requests (JV-AUD-002).
 *
 * Accepted origins:
 *  - Every entry in `trustedOrigins` (`ADMIN_TRUSTED_ORIGIN` env var)
 *  - The `NEXT_PUBLIC_SITE_URL` origin, plus its www / apex variant
 *  - The request's own host (same-origin, via `x-forwarded-host` / `host`)
 *  - Any `localhost` / `127.0.0.1` origin in non-production environments
 *
 * When `Origin` is absent (non-browser clients or same-origin edge cases),
 * falls back to the `Referer` header's origin. Cross-origin requests from
 * untrusted external domains are still rejected.
 */
export type AdminOriginCheck =
  | { ok: true }
  | { ok: false; detail: string };

export function checkMutationOrigin(
  request: Request,
  trustedOrigins: string[],
): AdminOriginCheck {
  const rawOrigin = request.headers.get("origin");
  const rawReferer = request.headers.get("referer");

  // Resolve the request's origin signal. Prefer Origin; fall back to Referer's
  // origin when Origin is absent (non-browser clients, same-origin edge cases).
  let parsedOrigin: string | null = null;
  if (rawOrigin !== null) {
    const parsed = parseRequestOrigin(rawOrigin);
    if (!parsed.ok) {
      return { ok: false, detail: parsed.reason };
    }
    parsedOrigin = parsed.origin;
  } else if (rawReferer !== null) {
    try {
      parsedOrigin = new URL(rawReferer).origin;
    } catch {
      return { ok: false, detail: "referer_malformed" };
    }
  } else {
    return { ok: false, detail: "origin_missing" };
  }

  // Build the accepted-origin set.
  const accepted = new Set(trustedOrigins);
  addSiteUrlOrigins(accepted);

  const requestOrigin = getRequestOrigin(request);
  if (requestOrigin) accepted.add(requestOrigin);

  // Local development: accept any localhost / 127.0.0.1 origin.
  if (process.env.NODE_ENV !== "production") {
    try {
      const url = new URL(parsedOrigin);
      if (
        url.hostname === "localhost" ||
        url.hostname === "127.0.0.1" ||
        url.hostname === "::1" ||
        url.hostname === "[::1]" ||
        url.hostname.endsWith(".localhost")
      ) {
        accepted.add(parsedOrigin);
      }
    } catch {
      // Origin already parsed above; unreachable in practice.
    }
  }

  if (!accepted.has(parsedOrigin)) {
    return { ok: false, detail: "origin_mismatch" };
  }

  return { ok: true };
}

/**
 * Authenticates an Admin request.
 *
 * Order:
 * 1. Fail closed if server-side Admin configuration is incomplete.
 * 2. For mutations, validate the origin signal.
 * 3. Read the HttpOnly session cookie.
 * 4. Verify token signature and expiry.
 * 5. Require the token subject to match the configured operator username.
 *
 * This function does not perform database writes or create sessions.
 */
export function guardAdminRequest(
  request: Request,
  options: AdminGuardOptions = {},
): AdminGuardResult {
  if (!isAdminConfigured()) {
    return failure(
      503,
      "ADMIN_NOT_CONFIGURED",
      "admin_not_configured",
    );
  }

  const config = getAdminConfig();

  if (!config) {
    return failure(
      503,
      "ADMIN_NOT_CONFIGURED",
      "admin_not_configured",
    );
  }

  if (options.mutation === true) {
    const originCheck = checkMutationOrigin(
      request,
      config.trustedOrigins,
    );

    if (!originCheck.ok) {
      return failure(
        403,
        "ADMIN_CSRF_REJECTED",
        originCheck.detail,
      );
    }
  }

  const token = readAdminSessionCookie(
    request.headers.get("cookie"),
  );

  if (!token) {
    return failure(
      401,
      "ADMIN_UNAUTHORIZED",
      "cookie_missing",
    );
  }

  const verified = verifyAdminSessionToken(
    token,
    config.signingKey,
  );

  if (!verified.ok) {
    return failure(
      401,
      "ADMIN_UNAUTHORIZED",
      `session_${verified.reason}`,
    );
  }

  if (verified.session.sub !== config.username) {
    return failure(
      401,
      "ADMIN_UNAUTHORIZED",
      "subject_mismatch",
    );
  }

  return {
    ok: true,
    username: verified.session.sub,
  };
}

/**
 * Convenience token-only authentication for server-side routes that already
 * extracted the cookie value. It still enforces configuration and subject match.
 */
export function authenticateAdminToken(
  token: string | null,
): AdminGuardResult {
  if (!isAdminConfigured()) {
    return failure(
      503,
      "ADMIN_NOT_CONFIGURED",
      "admin_not_configured",
    );
  }

  const config = getAdminConfig();

  if (!config) {
    return failure(
      503,
      "ADMIN_NOT_CONFIGURED",
      "admin_not_configured",
    );
  }

  if (!token) {
    return failure(
      401,
      "ADMIN_UNAUTHORIZED",
      "cookie_missing",
    );
  }

  const verified = verifyAdminSessionToken(
    token,
    config.signingKey,
  );

  if (!verified.ok) {
    return failure(
      401,
      "ADMIN_UNAUTHORIZED",
      `session_${verified.reason}`,
    );
  }

  if (verified.session.sub !== config.username) {
    return failure(
      401,
      "ADMIN_UNAUTHORIZED",
      "subject_mismatch",
    );
  }

  return {
    ok: true,
    username: verified.session.sub,
  };
}
