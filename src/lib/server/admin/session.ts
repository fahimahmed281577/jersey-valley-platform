
import "server-only";

import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";

import {
  MIN_SIGNING_KEY_LENGTH,
  MAX_SIGNING_KEY_LENGTH,
} from "@/lib/server/admin/config";

/**
 * Signed, expiring admin session tokens and their cookie serialisation.
 *
 * Token: v1.<base64url payload>.<base64url HMAC-SHA256>
 * Payload: { sub, iat, exp, jti } (seconds since epoch).
 *
 * Sessions are stateless. Rotating ADMIN_SESSION_SECRET invalidates
 * every existing session immediately.
 *
 * COOKIE/TTL INVARIANT:
 * No public helper pairs an arbitrary Max-Age with a caller-supplied token.
 * Cookie Max-Age is derived from the token's verified remaining lifetime.
 */

export const ADMIN_SESSION_COOKIE = "jv_admin_session";
export const ADMIN_SESSION_VERSION = "v1";

export const MAX_SESSION_LIFETIME_SECONDS = 8 * 60 * 60;
export const DEFAULT_SESSION_TTL_SECONDS = MAX_SESSION_LIFETIME_SECONDS;

export const MAX_SESSION_TOKEN_LENGTH = 2_048;

const CLOCK_SKEW_SECONDS = 60;
const MIN_SUBJECT_LENGTH = 1;
const MAX_SUBJECT_LENGTH = 128;
const MIN_JTI_LENGTH = 16;
const MAX_JTI_LENGTH = 64;
const PAYLOAD_KEYS = ["sub", "iat", "exp", "jti"] as const;

const BASE64URL_PATTERN = /^[A-Za-z0-9_-]+$/;

export type AdminSession = {
  sub: string;
  iat: number;
  exp: number;
  jti: string;
};

export type VerifySessionReason =
  | "malformed"
  | "unsupported_version"
  | "bad_signature"
  | "expired"
  | "not_yet_valid"
  | "inconsistent";

export type VerifySessionResult =
  | { ok: true; session: AdminSession }
  | { ok: false; reason: VerifySessionReason };

function encodeBase64Url(input: Buffer | string): string {
  return Buffer.from(input).toString("base64url");
}

function decodeBase64Url(input: string): Buffer | null {
  if (input.length === 0) return null;
  if (!BASE64URL_PATTERN.test(input)) return null;
  if (input.length % 4 === 1) return null;

  const buffer = Buffer.from(
    input.replace(/-/g, "+").replace(/_/g, "/"),
    "base64",
  );

  if (buffer.length === 0) return null;
  if (encodeBase64Url(buffer) !== input) return null;

  return buffer;
}

function sign(payloadPart: string, signingKey: string): Buffer {
  return createHmac("sha256", signingKey).update(payloadPart).digest();
}

function assertLifetime(ttlSeconds: number): number {
  if (
    !Number.isInteger(ttlSeconds) ||
    ttlSeconds <= 0 ||
    ttlSeconds > MAX_SESSION_LIFETIME_SECONDS
  ) {
    throw new Error(
      `session lifetime must be 1..${MAX_SESSION_LIFETIME_SECONDS} seconds`,
    );
  }

  return ttlSeconds;
}

export type CreateSessionOptions = {
  username: string;
  signingKey: string;
  now?: number;
  ttlSeconds?: number;
};

/** Issues a signed session token. */
export function createAdminSessionToken(
  options: CreateSessionOptions,
): string {
  const username = options.username.trim();

  if (
    username.length < MIN_SUBJECT_LENGTH ||
    username.length > MAX_SUBJECT_LENGTH
  ) {
    throw new Error("invalid session subject");
  }

  if (
    typeof options.signingKey !== "string" ||
    options.signingKey.length < MIN_SIGNING_KEY_LENGTH ||
    options.signingKey.length > MAX_SIGNING_KEY_LENGTH
  ) {
    throw new Error("invalid signing key");
  }

  const ttl = assertLifetime(
    options.ttlSeconds ?? DEFAULT_SESSION_TTL_SECONDS,
  );

  const nowSeconds = Math.floor((options.now ?? Date.now()) / 1000);

  const payload: AdminSession = {
    sub: username,
    iat: nowSeconds,
    exp: nowSeconds + ttl,
    jti: randomBytes(12).toString("hex"),
  };

  const payloadPart = encodeBase64Url(JSON.stringify(payload));
  const signaturePart = encodeBase64Url(
    sign(payloadPart, options.signingKey),
  );

  return `${ADMIN_SESSION_VERSION}.${payloadPart}.${signaturePart}`;
}

function parsePayload(raw: unknown): AdminSession | null {
  if (
    typeof raw !== "object" ||
    raw === null ||
    Array.isArray(raw)
  ) {
    return null;
  }

  const keys = Object.keys(raw);

  if (keys.length !== PAYLOAD_KEYS.length) return null;

  for (const key of PAYLOAD_KEYS) {
    if (!keys.includes(key)) return null;
  }

  const value = raw as Record<string, unknown>;

  if (typeof value.sub !== "string") return null;

  if (
    value.sub.length < MIN_SUBJECT_LENGTH ||
    value.sub.length > MAX_SUBJECT_LENGTH
  ) {
    return null;
  }

  if (
    typeof value.iat !== "number" ||
    !Number.isInteger(value.iat) ||
    value.iat < 0
  ) {
    return null;
  }

  if (
    typeof value.exp !== "number" ||
    !Number.isInteger(value.exp) ||
    value.exp < 0
  ) {
    return null;
  }

  if (typeof value.jti !== "string") return null;

  if (
    value.jti.length < MIN_JTI_LENGTH ||
    value.jti.length > MAX_JTI_LENGTH
  ) {
    return null;
  }

  if (!/^[0-9a-f]+$/.test(value.jti)) return null;

  return {
    sub: value.sub,
    iat: value.iat,
    exp: value.exp,
    jti: value.jti,
  };
}

/** Verifies length, version, structure, signature and timestamps. Never throws. */
export function verifyAdminSessionToken(
  token: unknown,
  signingKey: unknown,
  now: number = Date.now(),
): VerifySessionResult {
  if (typeof token !== "string" || token.length === 0) {
    return { ok: false, reason: "malformed" };
  }

  if (token.length > MAX_SESSION_TOKEN_LENGTH) {
    return { ok: false, reason: "malformed" };
  }

  if (
    typeof signingKey !== "string" ||
    signingKey.length < MIN_SIGNING_KEY_LENGTH ||
    signingKey.length > MAX_SIGNING_KEY_LENGTH
  ) {
    return { ok: false, reason: "bad_signature" };
  }

  const parts = token.split(".");

  if (parts.length !== 3) {
    return { ok: false, reason: "malformed" };
  }

  if (parts[0] !== ADMIN_SESSION_VERSION) {
    return { ok: false, reason: "unsupported_version" };
  }

  const [, payloadPart, signaturePart] = parts;

  if (!payloadPart || !signaturePart) {
    return { ok: false, reason: "malformed" };
  }

  const providedSignature = decodeBase64Url(signaturePart);

  if (!providedSignature) {
    return { ok: false, reason: "malformed" };
  }

  const expectedSignature = sign(payloadPart, signingKey);

  if (
    providedSignature.length !== expectedSignature.length ||
    !timingSafeEqual(providedSignature, expectedSignature)
  ) {
    return { ok: false, reason: "bad_signature" };
  }

  const payloadBuffer = decodeBase64Url(payloadPart);

  if (!payloadBuffer) {
    return { ok: false, reason: "malformed" };
  }

  let parsedRaw: unknown;

  try {
    parsedRaw = JSON.parse(payloadBuffer.toString("utf8"));
  } catch {
    return { ok: false, reason: "malformed" };
  }

  const session = parsePayload(parsedRaw);

  if (!session) {
    return { ok: false, reason: "malformed" };
  }

  if (session.exp <= session.iat) {
    return { ok: false, reason: "inconsistent" };
  }

  if (
    session.exp - session.iat >
    MAX_SESSION_LIFETIME_SECONDS
  ) {
    return { ok: false, reason: "inconsistent" };
  }

  const nowSeconds = Math.floor(now / 1000);

  if (session.iat > nowSeconds + CLOCK_SKEW_SECONDS) {
    return { ok: false, reason: "not_yet_valid" };
  }

  if (session.exp <= nowSeconds) {
    return { ok: false, reason: "expired" };
  }

  if (
    session.exp >
    nowSeconds + MAX_SESSION_LIFETIME_SECONDS + CLOCK_SKEW_SECONDS
  ) {
    return { ok: false, reason: "inconsistent" };
  }

  return { ok: true, session };
}

// ---------------------------------------------------------------------------
// Cookie handling
// ---------------------------------------------------------------------------

export type AdminCookieOptions = {
  name: string;
  httpOnly: true;
  secure: boolean;
  sameSite: "strict";
  path: string;
};

export function adminSessionCookieOptions(): AdminCookieOptions {
  return {
    name: ADMIN_SESSION_COOKIE,
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "strict",
    path: "/",
  };
}

/** Module-private. Only reachable through the verifying builders below. */
function serialiseCookie(
  value: string,
  maxAge: number,
  extra: string[] = [],
): string {
  const options = adminSessionCookieOptions();

  const parts = [
    `${options.name}=${value}`,
    `Path=${options.path}`,
    "HttpOnly",
    "SameSite=Strict",
    `Max-Age=${maxAge}`,
    ...extra,
  ];

  if (options.secure) parts.push("Secure");

  return parts.join("; ");
}

/**
 * The ONLY way to serialise a session cookie.
 *
 * Verifies the token and derives Max-Age from its real remaining lifetime.
 * It never accepts an arbitrary TTL from the caller.
 */
export function buildAdminSessionCookieForToken(
  token: string,
  signingKey: string,
  now: number = Date.now(),
): string {
  const verified = verifyAdminSessionToken(token, signingKey, now);

  if (!verified.ok) {
    throw new Error(
      `cannot serialise a cookie for an invalid session: ${verified.reason}`,
    );
  }

  const nowSeconds = Math.floor(now / 1000);
  const remaining = verified.session.exp - nowSeconds;

  if (remaining <= 0) {
    throw new Error("cannot serialise a cookie for an expired session");
  }

  return serialiseCookie(
    token,
    Math.min(remaining, MAX_SESSION_LIFETIME_SECONDS),
  );
}

export function buildClearedAdminSessionCookie(): string {
  return serialiseCookie(
    "",
    0,
    ["Expires=Thu, 01 Jan 1970 00:00:00 GMT"],
  );
}

export type AdminCookiePair = {
  token: string;
  cookie: string;
  ttlSeconds: number;
  expiresAt: number;
};

/**
 * Preferred single public issuance API for the login route.
 * Token and cookie are produced from one lifetime value.
 */
export function createAdminSessionCookie(
  options: CreateSessionOptions,
): AdminCookiePair {
  const ttlSeconds = assertLifetime(
    options.ttlSeconds ?? DEFAULT_SESSION_TTL_SECONDS,
  );

  const now = options.now ?? Date.now();

  const token = createAdminSessionToken({
    ...options,
    now,
    ttlSeconds,
  });

  const cookie = buildAdminSessionCookieForToken(
    token,
    options.signingKey,
    now,
  );

  return {
    token,
    cookie,
    ttlSeconds,
    expiresAt: Math.floor(now / 1000) + ttlSeconds,
  };
}

/** Reads the session cookie from a raw Cookie header value. */
export function readAdminSessionCookie(
  cookieHeader: string | null,
): string | null {
  if (!cookieHeader) return null;

  for (const pair of cookieHeader.split(";")) {
    const index = pair.indexOf("=");

    if (index === -1) continue;

    if (
      pair.slice(0, index).trim() !== ADMIN_SESSION_COOKIE
    ) {
      continue;
    }

    const value = pair.slice(index + 1).trim();

    return value.length > 0 ? value : null;
  }

  return null;
}
