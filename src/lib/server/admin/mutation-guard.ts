import "server-only";

import {
  areAdminWritesEnabled,
  getAdminConfig,
} from "@/lib/server/admin/config";
import { guardAdminRequest } from "@/lib/server/admin/guard";
import { jsonError } from "@/lib/server/admin/http";
import {
  consumeAdminMutationRateLimit,
  getAdminClientIdentity,
} from "@/lib/server/admin/rate-limit";

export type AdminMutationGuardSuccess = {
  ok: true;
  username: string;
};

export type AdminMutationGuardFailure = {
  ok: false;
  response: Response;
};

export type AdminMutationGuardResult =
  | AdminMutationGuardSuccess
  | AdminMutationGuardFailure;

/**
 * Unified server-side security gate for all Admin state-changing API routes.
 * Enforces in strict order:
 * 1. Server-side Admin configuration presence (503).
 * 2. Strict `Origin` header validation + HttpOnly HMAC session authentication (401/403).
 * 3. `ADMIN_WRITES_ENABLED` feature flag check (503).
 * 4. Process-local mutation rate limit (429 with `Retry-After`).
 */
export function guardAdminMutationRequest(
  request: Request,
  scope: string,
): AdminMutationGuardResult {
  const config = getAdminConfig();
  if (!config) {
    return { ok: false, response: jsonError(503, "ADMIN_NOT_CONFIGURED") };
  }

  const auth = guardAdminRequest(request, { mutation: true });
  if (!auth.ok) {
    return { ok: false, response: jsonError(auth.status, auth.code) };
  }

  if (!areAdminWritesEnabled()) {
    return { ok: false, response: jsonError(503, "ADMIN_WRITES_DISABLED") };
  }

  const client = getAdminClientIdentity(request);
  const verdict = consumeAdminMutationRateLimit({
    ip: client.key,
    username: auth.username,
    scope,
  });
  if (!verdict.allowed) {
    return {
      ok: false,
      response: jsonError(
        429,
        "ADMIN_RATE_LIMITED",
        { retryAfterSeconds: verdict.retryAfterSeconds },
        { "Retry-After": String(verdict.retryAfterSeconds) },
      ),
    };
  }

  return { ok: true, username: auth.username };
}
