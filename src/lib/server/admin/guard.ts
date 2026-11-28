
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
 * Checks the Origin header for state-changing Admin requests (JV-AUD-002).
 *
 * An explicit, well-formed `Origin` header is mandatory and must match an entry
 * in `trustedOrigins` (`ADMIN_TRUSTED_ORIGIN`). `Sec-Fetch-Site`, `Host`,
 * `X-Forwarded-Host`, and `X-Forwarded-Proto` are never accepted as substitutes
 * when `Origin` is absent.
 */
export type AdminOriginCheck =
  | { ok: true }
  | { ok: false; detail: string };

export function checkMutationOrigin(
  request: Request,
  trustedOrigins: string[],
): AdminOriginCheck {
  const rawOrigin = request.headers.get("origin");

  if (rawOrigin === null) {
    return { ok: false, detail: "origin_missing" };
  }

  const parsed = parseRequestOrigin(rawOrigin);

  if (!parsed.ok) {
    return { ok: false, detail: parsed.reason };
  }

  if (!trustedOrigins.includes(parsed.origin)) {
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
