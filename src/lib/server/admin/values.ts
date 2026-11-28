
import "server-only";

import {
  randomBytes,
  scryptSync,
  timingSafeEqual,
} from "node:crypto";

import {
  parseStoredValue,
  SCRYPT_POLICY,
} from "@/lib/server/admin/config";

/**
 * Derives a password verifier using the approved scrypt policy.
 *
 * Output format:
 * scrypt$N$r$p$saltHex$derivedHex
 *
 * The returned value is intended for a server-side environment variable.
 * Never expose it to browser code or logs.
 */
export function deriveStoredValue(candidate: string): string {
  if (typeof candidate !== "string" || candidate.length === 0) {
    throw new Error("Password candidate must be a non-empty string.");
  }

  const N = 16_384;
  const r = 8;
  const p = 1;
  const salt = randomBytes(SCRYPT_POLICY.saltHexLength / 2);

  const derived = scryptSync(candidate, salt, 64, {
    N,
    r,
    p,
    maxmem: SCRYPT_POLICY.maxMemoryBytes,
  });

  return [
    "scrypt",
    N,
    r,
    p,
    salt.toString("hex"),
    derived.toString("hex"),
  ].join("$");
}

/**
 * Verifies a candidate against a stored scrypt value.
 * Invalid formats and unsupported parameters fail closed before derivation.
 */
export function verifyStoredValue(
  candidate: string,
  storedValue: string,
): boolean {
  if (typeof candidate !== "string" || typeof storedValue !== "string") {
    return false;
  }

  const parsed = parseStoredValue(storedValue);
  if (!parsed) return false;

  try {
    const expected = Buffer.from(parsed.derived, "hex");
    const actual = scryptSync(
      candidate,
      Buffer.from(parsed.salt, "hex"),
      expected.length,
      {
        N: parsed.N,
        r: parsed.r,
        p: parsed.p,
        maxmem: SCRYPT_POLICY.maxMemoryBytes,
      },
    );

    return (
      actual.length === expected.length &&
      timingSafeEqual(actual, expected)
    );
  } catch {
    return false;
  }
}
