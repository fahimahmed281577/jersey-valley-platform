
import "server-only";

import { MAX_ADMIN_LOGIN_INPUT_LENGTH } from "@/lib/server/admin/config";

/**
 * Login brute-force protection (LOCAL, per-process fallback).
 *
 * Counters live in this Node process only. They are NOT distributed protection:
 * multiple instances allow multiple independent attempt budgets, and a restart
 * clears counters. Before horizontal scaling, use a shared store such as Redis.
 *
 * PROXY TRUST:
 * VERCEL=1 alone establishes NO trust in forwarded headers.
 *
 * JV_TRUSTED_PROXY=1 is an explicit operator opt-in. Set it only after verifying
 * that your trusted proxy ALWAYS overwrites incoming x-real-ip and
 * x-forwarded-for values. It must never append to an untrusted client value.
 *
 * Without that verified overwrite guarantee, leave JV_TRUSTED_PROXY unset.
 * No forwarded header is read when trust is disabled.
 */

export const ADMIN_LOGIN_RATE_LIMIT = {
  windowMs: 15 * 60 * 1000,
  maxFailuresPerIp: 5,
  maxFailuresPerUsername: 10,
  maxTrackedKeys: 1_000,
  maxTimestampsPerBucket: 32,
} as const;

type AttemptLog = readonly number[];

const ipAttempts = new Map<string, AttemptLog>();
const usernameAttempts = new Map<string, AttemptLog>();

function prune(timestamps: AttemptLog, now: number): AttemptLog {
  const cutoff = now - ADMIN_LOGIN_RATE_LIMIT.windowMs;
  return timestamps.filter((value) => value > cutoff);
}

function readBucket(
  store: Map<string, AttemptLog>,
  key: string,
  now: number,
): AttemptLog {
  const existing = store.get(key);

  if (!existing) return [];

  const pruned = prune(existing, now);

  if (pruned.length === 0) {
    store.delete(key);
    return [];
  }

  if (pruned !== existing) {
    store.set(key, pruned);
  }

  return pruned;
}

/** Writes a bucket, evicting the least-recently-touched key at the cap. */
function writeBucket(
  store: Map<string, AttemptLog>,
  key: string,
  timestamps: AttemptLog,
): void {
  store.delete(key);

  if (timestamps.length === 0) return;

  const capped = timestamps.slice(
    -ADMIN_LOGIN_RATE_LIMIT.maxTimestampsPerBucket,
  );

  if (store.size >= ADMIN_LOGIN_RATE_LIMIT.maxTrackedKeys) {
    const oldest = store.keys().next();

    if (!oldest.done) {
      store.delete(oldest.value);
    }
  }

  store.set(key, capped);
}

function secondsUntilOldestExpires(
  timestamps: AttemptLog,
  now: number,
): number {
  if (timestamps.length === 0) return 0;

  const oldest = Math.min(...timestamps);
  const remainingMs =
    oldest + ADMIN_LOGIN_RATE_LIMIT.windowMs - now;

  return Math.max(1, Math.ceil(remainingMs / 1000));
}

export type LoginRateLimitVerdict = {
  allowed: boolean;
  retryAfterSeconds: number;
  reason: "ip" | "username" | null;
};

const EMPTY_USERNAME_RATE_LIMIT_KEY = "\u0000empty";

export function normalizeRateLimitUsername(username: unknown): string {
  if (typeof username !== "string") {
    return EMPTY_USERNAME_RATE_LIMIT_KEY;
  }

  const normalized = username
    .trim()
    .toLowerCase()
    .slice(0, MAX_ADMIN_LOGIN_INPUT_LENGTH);

  return normalized.length > 0
    ? normalized
    : EMPTY_USERNAME_RATE_LIMIT_KEY;
}

function normaliseUsername(username: unknown): string {
  return normalizeRateLimitUsername(username);
}

/**
 * Checks both counters before processing a login attempt.
 * ip: null means no trusted client identity exists, so only the username
 * counter applies.
 */
export function checkAdminLoginRateLimit(params: {
  ip: string | null;
  username: string;
  now?: number;
}): LoginRateLimitVerdict {
  const now = params.now ?? Date.now();
  const userKey = normaliseUsername(params.username);

  if (params.ip !== null) {
    const ipLog = readBucket(ipAttempts, params.ip, now);

    if (ipLog.length >= ADMIN_LOGIN_RATE_LIMIT.maxFailuresPerIp) {
      return {
        allowed: false,
        retryAfterSeconds: secondsUntilOldestExpires(ipLog, now),
        reason: "ip",
      };
    }
  }

  const userLog = readBucket(usernameAttempts, userKey, now);

  if (
    userLog.length >=
    ADMIN_LOGIN_RATE_LIMIT.maxFailuresPerUsername
  ) {
    return {
      allowed: false,
      retryAfterSeconds: secondsUntilOldestExpires(userLog, now),
      reason: "username",
    };
  }

  return {
    allowed: true,
    retryAfterSeconds: 0,
    reason: null,
  };
}

/** Records a failed attempt against the applicable counters. */
export function recordAdminLoginFailure(params: {
  ip: string | null;
  username: string;
  now?: number;
}): void {
  const now = params.now ?? Date.now();
  const userKey = normaliseUsername(params.username);

  if (params.ip !== null) {
    writeBucket(ipAttempts, params.ip, [
      ...readBucket(ipAttempts, params.ip, now),
      now,
    ]);
  }

  writeBucket(usernameAttempts, userKey, [
    ...readBucket(usernameAttempts, userKey, now),
    now,
  ]);
}

/** Clears both counters after a successful login. */
export function clearAdminLoginFailures(params: {
  ip: string | null;
  username: string;
}): void {
  if (params.ip !== null) {
    ipAttempts.delete(params.ip);
  }

  usernameAttempts.delete(normaliseUsername(params.username));
}

/** Test/operations helper. */
export function resetAdminRateLimiters(): void {
  ipAttempts.clear();
  usernameAttempts.clear();
  mutationAttempts.clear();
}

/**
 * Process-local Admin mutation rate limiter (separate from login limiter).
 * ---------------------------------------------------------------------------
 * Counters live in this Node process only and are NOT distributed across
 * multiple instances or serverless workers.
 */
export const ADMIN_MUTATION_RATE_LIMIT = {
  windowMs: 60 * 1000,
  maxMutationsPerWindow: 60,
  maxTrackedKeys: 1_000,
  maxTimestampsPerBucket: 128,
} as const;

const mutationAttempts = new Map<string, AttemptLog>();

export type MutationRateLimitVerdict = {
  allowed: boolean;
  retryAfterSeconds: number;
  remaining: number;
};

function readMutationBucket(key: string, now: number): AttemptLog {
  const existing = mutationAttempts.get(key);
  if (!existing) return [];
  const cutoff = now - ADMIN_MUTATION_RATE_LIMIT.windowMs;
  const pruned = existing.filter((value) => value > cutoff);
  if (pruned.length === 0) {
    mutationAttempts.delete(key);
    return [];
  }
  if (pruned !== existing) {
    mutationAttempts.set(key, pruned);
  }
  return pruned;
}

function writeMutationBucket(key: string, timestamps: AttemptLog): void {
  mutationAttempts.delete(key);
  if (timestamps.length === 0) return;
  const capped = timestamps.slice(
    -ADMIN_MUTATION_RATE_LIMIT.maxTimestampsPerBucket,
  );
  if (mutationAttempts.size >= ADMIN_MUTATION_RATE_LIMIT.maxTrackedKeys) {
    const oldest = mutationAttempts.keys().next();
    if (!oldest.done) mutationAttempts.delete(oldest.value);
  }
  mutationAttempts.set(key, capped);
}

/**
 * Checks and consumes one mutation token for an authenticated Admin operator.
 * Keyed by scope + normalized username (+ trusted IP when proxy trust is enabled).
 */
export function consumeAdminMutationRateLimit(params: {
  ip: string | null;
  username: string;
  scope?: string;
  now?: number;
}): MutationRateLimitVerdict {
  const now = params.now ?? Date.now();
  const scope = (params.scope ?? "admin-mutation").trim().toLowerCase();
  const userKey = normaliseUsername(params.username);
  const bucketKey = params.ip
    ? `${scope}:${userKey}:${params.ip}`
    : `${scope}:${userKey}`;

  const current = readMutationBucket(bucketKey, now);
  if (current.length >= ADMIN_MUTATION_RATE_LIMIT.maxMutationsPerWindow) {
    const oldest = Math.min(...current);
    const remainingMs = oldest + ADMIN_MUTATION_RATE_LIMIT.windowMs - now;
    return {
      allowed: false,
      retryAfterSeconds: Math.max(1, Math.ceil(remainingMs / 1000)),
      remaining: 0,
    };
  }

  const next = [...current, now];
  writeMutationBucket(bucketKey, next);
  return {
    allowed: true,
    retryAfterSeconds: 0,
    remaining: Math.max(
      0,
      ADMIN_MUTATION_RATE_LIMIT.maxMutationsPerWindow - next.length,
    ),
  };
}

export function resetAdminMutationRateLimiter(): void {
  mutationAttempts.clear();
}

/** Exposes sizes only, never client identities. */
export function getAdminRateLimitState(): {
  ipKeys: number;
  usernameKeys: number;
} {
  return {
    ipKeys: ipAttempts.size,
    usernameKeys: usernameAttempts.size,
  };
}

/**
 * Proxy trust is enabled only by an explicit operator-controlled opt-in.
 * VERCEL=1 is intentionally ignored until its header-overwrite guarantee
 * has been independently verified.
 */
export type ProxyTrust = "none" | "proxy";

export function resolveProxyTrust(): ProxyTrust {
  return process.env.JV_TRUSTED_PROXY === "1"
    ? "proxy"
    : "none";
}

export type AdminClientIdentity = {
  key: string | null;
  trusted: boolean;
  source: "proxy-real-ip" | "proxy-forwarded" | "none";
};

/**
 * Returns a trusted client identity only when proxy trust is explicitly enabled.
 * Never reads forwarded headers in the default/untrusted mode.
 */
export function getAdminClientIdentity(
  request: Request,
): AdminClientIdentity {
  const trust = resolveProxyTrust();

  if (trust === "proxy") {
    const realIp = request.headers.get("x-real-ip")?.trim();

    if (realIp) {
      return {
        key: realIp,
        trusted: true,
        source: "proxy-real-ip",
      };
    }

    const hops = (
      request.headers.get("x-forwarded-for") ?? ""
    ).split(",");

    const lastHop = hops[hops.length - 1]?.trim();

    if (lastHop) {
      return {
        key: lastHop,
        trusted: true,
        source: "proxy-forwarded",
      };
    }
  }

  return {
    key: null,
    trusted: false,
    source: "none",
  };
}
