
import "server-only";

import { createHash, timingSafeEqual } from "node:crypto";

import {
  getAdminConfig,
  MAX_ADMIN_LOGIN_INPUT_LENGTH,
  normalizeAdminUsername,
} from "@/lib/server/admin/config";

import {
  verifyStoredValue,
} from "@/lib/server/admin/values";

import {
  createAdminSessionCookie,
  buildClearedAdminSessionCookie,
} from "@/lib/server/admin/session";

import {
  checkAdminLoginRateLimit,
  recordAdminLoginFailure,
  clearAdminLoginFailures,
  normalizeRateLimitUsername,
} from "@/lib/server/admin/rate-limit";

export type AdminLoginResult =
  | {
      ok: true;
      cookie: string;
      ttlSeconds: number;
    }
  | {
      ok: false;
      status: 401;
      error: "ADMIN_INVALID_CREDENTIALS";
    }
  | {
      ok: false;
      status: 429;
      error: "ADMIN_RATE_LIMITED";
      retryAfterSeconds: number;
    }
  | {
      ok: false;
      status: 503;
      error: "ADMIN_NOT_CONFIGURED";
    };

export type AdminLoginInput = {
  username: string;
  password: string;
  ip: string | null;
};

function isValidPasswordInput(password: unknown): password is string {
  return (
    typeof password === "string" &&
    password.length > 0 &&
    password.length <= MAX_ADMIN_LOGIN_INPUT_LENGTH
  );
}

function constantTimeStringEqual(
  candidate: string,
  expected: string,
): boolean {
  const candidateDigest = createHash("sha256")
    .update(candidate, "utf8")
    .digest();

  const expectedDigest = createHash("sha256")
    .update(expected, "utf8")
    .digest();

  return timingSafeEqual(candidateDigest, expectedDigest);
}

export function attemptAdminLogin(
  input: AdminLoginInput,
): AdminLoginResult {
  const config = getAdminConfig();

  if (!config) {
    return {
      ok: false,
      status: 503,
      error: "ADMIN_NOT_CONFIGURED",
    };
  }

  const rateLimitUsername = normalizeRateLimitUsername(
    input.username,
  );

  const rateLimit = checkAdminLoginRateLimit({
    ip: input.ip,
    username: rateLimitUsername,
  });

  if (!rateLimit.allowed) {
    return {
      ok: false,
      status: 429,
      error: "ADMIN_RATE_LIMITED",
      retryAfterSeconds: rateLimit.retryAfterSeconds,
    };
  }

  const normalizedUsername = normalizeAdminUsername(
    input.username,
    MAX_ADMIN_LOGIN_INPUT_LENGTH,
  );

  if (normalizedUsername === null || !isValidPasswordInput(input.password)) {
    recordAdminLoginFailure({
      ip: input.ip,
      username: rateLimitUsername,
    });

    return {
      ok: false,
      status: 401,
      error: "ADMIN_INVALID_CREDENTIALS",
    };
  }

  // Always perform password verification after the rate-limit
  // check, even when the username is incorrect.
  const passwordValid = verifyStoredValue(
    input.password,
    config.verifier,
  );

  const usernameValid = constantTimeStringEqual(
    normalizedUsername,
    config.username,
  );

  if (!usernameValid || !passwordValid) {
    recordAdminLoginFailure({
      ip: input.ip,
      username: rateLimitUsername,
    });

    return {
      ok: false,
      status: 401,
      error: "ADMIN_INVALID_CREDENTIALS",
    };
  }

  clearAdminLoginFailures({
    ip: input.ip,
    username: rateLimitUsername,
  });

  const session = createAdminSessionCookie({
    username: config.username,
    signingKey: config.signingKey,
  });

  return {
    ok: true,
    cookie: session.cookie,
    ttlSeconds: session.ttlSeconds,
  };
}

export function clearAdminSession(): string {
  return buildClearedAdminSessionCookie();
}
