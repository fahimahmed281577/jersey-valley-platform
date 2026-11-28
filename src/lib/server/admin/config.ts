
import "server-only";

/**
 * Jersey Valley — Admin panel configuration.
 * ---------------------------------------------------------------------------
 * Single-operator, private panel: no customer accounts, no public signup.
 * Every setting comes from server-side environment variables; no credential is
 * stored in the repository and nothing here is reachable from browser code.
 *
 * FAIL CLOSED: if any required setting is missing or invalid, no session can be
 * issued or verified and every admin page/API refuses access.
 *
 * Only setting NAMES and validation REASONS are ever surfaced — never values.
 */

export const KEY_USERNAME = "ADMIN_USERNAME";
export const KEY_VERIFIER = "ADMIN_PASSWORD_HASH";
export const KEY_SIGNING = "ADMIN_SESSION_SECRET";
export const KEY_TRUSTED_ORIGIN = "ADMIN_TRUSTED_ORIGIN";
export const KEY_WRITES = "ADMIN_WRITES_ENABLED";

export const MIN_SIGNING_KEY_LENGTH = 32;
export const MAX_SIGNING_KEY_LENGTH = 512;
export const MAX_ADMIN_USERNAME_LENGTH = 128;
export const MAX_ADMIN_LOGIN_INPUT_LENGTH = 200;

/**
 * Normalizes a candidate Admin username by trimming leading and trailing
 * whitespace while preserving exact character case. Returns null when the
 * input is not a string, is empty/whitespace-only, or exceeds maxLength.
 */
export function normalizeAdminUsername(
  value: unknown,
  maxLength: number = MAX_ADMIN_LOGIN_INPUT_LENGTH,
): string | null {
  if (typeof value !== "string") return null;
  if (value.length === 0 || value.length > maxLength) return null;
  const trimmed = value.trim();
  if (trimmed.length === 0 || trimmed.length > maxLength) return null;
  return trimmed;
}

/**
 * Approved scrypt policy. A stored value is rejected BEFORE any key derivation
 * runs if it does not match this exactly, so a hostile or corrupted
 * ADMIN_PASSWORD_HASH cannot force unbounded work or a weaker comparison.
 */
export const SCRYPT_POLICY = {
  minN: 16_384,
  maxN: 1_048_576,
  minR: 8,
  maxR: 32,
  minP: 1,
  maxP: 4,
  /** 16-byte salt → 32 hex characters. */
  saltHexLength: 32,
  /** 64-byte derived key → 128 hex characters. */
  derivedHexLength: 128,
  /** scrypt internal memory ceiling (128 * N * r) we refuse to exceed. */
  maxMemoryBytes: 64 * 1024 * 1024,
} as const;

const STORED_VALUE_PATTERN = new RegExp(
  "^scrypt\\$(\\d{1,7})\\$(\\d{1,3})\\$(\\d{1,3})\\$" +
    `([0-9a-f]{${SCRYPT_POLICY.saltHexLength}})` +
    `\\$([0-9a-f]{${SCRYPT_POLICY.derivedHexLength}})$`,
);

export type ParsedStoredValue = {
  N: number;
  r: number;
  p: number;
  salt: string;
  derived: string;
};

function isPowerOfTwo(value: number): boolean {
  return value > 0 && (value & (value - 1)) === 0;
}

/** Shape + policy check only — no derivation, no comparison. */
export function isStoredValueFormat(value: string): boolean {
  return parseStoredValue(value) !== null;
}

/** Parses and validates a stored value against the approved scrypt policy. */
export function parseStoredValue(value: string): ParsedStoredValue | null {
  if (typeof value !== "string") return null;
  const match = STORED_VALUE_PATTERN.exec(value.trim());
  if (!match) return null;

  const N = Number(match[1]);
  const r = Number(match[2]);
  const p = Number(match[3]);

  if (!Number.isInteger(N) || !isPowerOfTwo(N)) return null;
  if (N < SCRYPT_POLICY.minN || N > SCRYPT_POLICY.maxN) return null;
  if (!Number.isInteger(r) || r < SCRYPT_POLICY.minR || r > SCRYPT_POLICY.maxR) {
    return null;
  }
  if (!Number.isInteger(p) || p < SCRYPT_POLICY.minP || p > SCRYPT_POLICY.maxP) {
    return null;
  }
  if (128 * N * r > SCRYPT_POLICY.maxMemoryBytes) return null;

  const salt = match[4];
  const derived = match[5];
  if (salt.length !== SCRYPT_POLICY.saltHexLength) return null;
  if (derived.length !== SCRYPT_POLICY.derivedHexLength) return null;

  return { N, r, p, salt, derived };
}

function readSetting(name: string): string {
  const value = process.env[name];
  return typeof value === "string" ? value.trim() : "";
}

export type TrustedOriginOptions = {
  /**
   * Require HTTPS. Defaults to true in production and false in development, so
   * a production deployment can never accept a plaintext origin while local
   * development on http://localhost keeps working.
   */
  requireHttps?: boolean;
};

export type TrustedOriginResult = {
  origins: string[];
  /** Malformed entries: bad URL, credentials, path, query string or fragment. */
  invalidCount: number;
  /** HTTP entries rejected because the current environment requires HTTPS. */
  insecureCount: number;
  requireHttps: boolean;
};

/**
 * Admin mutations are only accepted from origins listed here: a comma-separated
 * list of absolute origins (`scheme://host[:port]`). Explicit ports are
 * preserved. Credentials, paths, query strings and fragments are rejected so an
 * entry can never accidentally widen the match.
 */
export function getTrustedOrigins(
  options: TrustedOriginOptions = {},
): TrustedOriginResult {
  const production = process.env.NODE_ENV === "production";
  const requireHttps = options.requireHttps ?? production;

  const raw = readSetting(KEY_TRUSTED_ORIGIN);
  if (raw.length === 0) {
    return { origins: [], invalidCount: 0, insecureCount: 0, requireHttps };
  }

  const origins: string[] = [];
  let invalidCount = 0;
  let insecureCount = 0;

  for (const entry of raw.split(",")) {
    const candidate = entry.trim();
    if (candidate.length === 0) continue;

    let url: URL;
    try {
      url = new URL(candidate);
    } catch {
      invalidCount += 1;
      continue;
    }

    const isHttp = url.protocol === "http:";
    const isHttps = url.protocol === "https:";
    const cleanPath = url.pathname === "/" || url.pathname === "";
    const cleanRest =
      url.search.length === 0 &&
      url.hash.length === 0 &&
      url.username.length === 0 &&
      url.password.length === 0;

    if ((!isHttp && !isHttps) || !cleanPath || !cleanRest) {
      invalidCount += 1;
      continue;
    }
    if (requireHttps && !isHttps) {
      insecureCount += 1;
      continue;
    }
    if (!origins.includes(url.origin)) origins.push(url.origin);
  }

  return { origins, invalidCount, insecureCount, requireHttps };
}

/** Names only — never values — of settings that still need owner setup. */
export function getAdminConfigErrors(): string[] {
  const errors: string[] = [];

  const username = readSetting(KEY_USERNAME);
  const verifier = readSetting(KEY_VERIFIER);
  const signingKey = readSetting(KEY_SIGNING);
  const trusted = getTrustedOrigins();

  if (username.length === 0) {
    errors.push(`${KEY_USERNAME} is missing`);
  } else if (username.length > MAX_ADMIN_USERNAME_LENGTH) {
    errors.push(
      `${KEY_USERNAME} is longer than ${MAX_ADMIN_USERNAME_LENGTH} characters`,
    );
  }

  if (verifier.length === 0) {
    errors.push(`${KEY_VERIFIER} is missing`);
  } else if (parseStoredValue(verifier) === null) {
    errors.push(
      `${KEY_VERIFIER} does not match the approved scrypt policy ` +
        `(salt ${SCRYPT_POLICY.saltHexLength} hex chars, ` +
        `derived key ${SCRYPT_POLICY.derivedHexLength} hex chars)`,
    );
  }

  if (signingKey.length === 0) {
    errors.push(`${KEY_SIGNING} is missing`);
  } else if (signingKey.length < MIN_SIGNING_KEY_LENGTH) {
    errors.push(`${KEY_SIGNING} must be at least ${MIN_SIGNING_KEY_LENGTH} characters`);
  } else if (signingKey.length > MAX_SIGNING_KEY_LENGTH) {
    errors.push(`${KEY_SIGNING} must be at most ${MAX_SIGNING_KEY_LENGTH} characters`);
  }

  if (trusted.origins.length === 0 && trusted.insecureCount === 0) {
    errors.push(
      `${KEY_TRUSTED_ORIGIN} is missing (comma-separated absolute origins, ` +
        `e.g. https://example.com)`,
    );
  }
  if (trusted.invalidCount > 0) {
    errors.push(
      `${KEY_TRUSTED_ORIGIN} contains ${trusted.invalidCount} invalid entry/entries`,
    );
  }
  if (trusted.insecureCount > 0) {
    errors.push(
      `${KEY_TRUSTED_ORIGIN} contains ${trusted.insecureCount} non-HTTPS entry/entries ` +
        `(HTTPS is required when NODE_ENV=production)`,
    );
  }

  return errors;
}

export function isAdminConfigured(): boolean {
  return getAdminConfigErrors().length === 0;
}

export type AdminConfig = {
  username: string;
  verifier: string;
  signingKey: string;
  trustedOrigins: string[];
};

export function getAdminConfig(): AdminConfig | null {
  if (!isAdminConfigured()) return null;
  const { origins } = getTrustedOrigins();
  if (origins.length === 0) return null;
  return {
    username: readSetting(KEY_USERNAME),
    verifier: readSetting(KEY_VERIFIER),
    signingKey: readSetting(KEY_SIGNING),
    trustedOrigins: origins,
  };
}

/**
 * Writes stay OFF unless explicitly configured. Read paths and the existing
 * order-confirmation RPC are unaffected by this flag.
 */
export function areAdminWritesEnabled(): boolean {
  return readSetting(KEY_WRITES) === "true";
}
