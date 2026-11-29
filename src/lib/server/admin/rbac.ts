import "server-only";

import { cache } from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import {
  ALL_ADMIN_PERMISSIONS,
  hasAdminPermission,
  resolveFirstPermittedAdminRoute,
  type AdminPermission,
  type AdminRole,
} from "@/lib/admin-permissions";
import {
  areAdminWritesEnabled,
  getAdminConfig,
  isAdminConfigured,
} from "@/lib/server/admin/config";
import { checkMutationOrigin } from "@/lib/server/admin/guard";
import { jsonError } from "@/lib/server/admin/http";
import {
  parseModeratorSessionSubject,
  verifyLiveModeratorSession,
} from "@/lib/server/moderators-service";
import {
  AdminConfigurationError,
  readMemoizedAdminCookieValue,
} from "@/lib/server/admin/page-guard";
import {
  consumeAdminMutationRateLimit,
  getAdminClientIdentity,
} from "@/lib/server/admin/rate-limit";
import {
  ADMIN_SESSION_COOKIE,
  readAdminSessionCookie,
  verifyAdminSessionToken,
} from "@/lib/server/admin/session";

export type AuthenticatedAdminActor = {
  role: AdminRole;
  username: string;
  displayName: string;
  moderatorId?: string;
  permissions: readonly AdminPermission[];
};

export type ResolveAdminActorResult =
  | { ok: true; actor: AuthenticatedAdminActor; writesEnabled: boolean }
  | {
      ok: false;
      status: 401 | 503;
      code: "ADMIN_NOT_CONFIGURED" | "ADMIN_UNAUTHORIZED";
    };

/**
 * Resolves the authenticated Admin actor (Owner or live-verified Moderator)
 * from a raw `jv_admin_session` token.
 * - Owner tokens match `config.username` with zero database queries.
 * - Moderator tokens (`mod:<uuid>:v<n>`) are verified live against
 *   `public.admin_moderators` (`is_active === true` and matching `token_version`)
 *   so suspension or permission changes take effect immediately.
 */
export async function resolveAdminActorFromToken(
  rawToken: string | null,
): Promise<ResolveAdminActorResult> {
  if (!isAdminConfigured()) {
    return { ok: false, status: 503, code: "ADMIN_NOT_CONFIGURED" };
  }
  const config = getAdminConfig();
  if (!config) {
    return { ok: false, status: 503, code: "ADMIN_NOT_CONFIGURED" };
  }

  if (!rawToken || rawToken.trim().length === 0) {
    return { ok: false, status: 401, code: "ADMIN_UNAUTHORIZED" };
  }

  const verified = verifyAdminSessionToken(rawToken.trim(), config.signingKey);
  if (!verified.ok) {
    return { ok: false, status: 401, code: "ADMIN_UNAUTHORIZED" };
  }

  const { sub } = verified.session;

  // 1. Unbreakable env-configured Owner (Super Admin)
  if (sub === config.username) {
    return {
      ok: true,
      writesEnabled: areAdminWritesEnabled(),
      actor: {
        role: "owner",
        username: config.username,
        displayName: "Owner",
        permissions: ALL_ADMIN_PERMISSIONS,
      },
    };
  }

  // 2. Database-backed Moderator (live revocation + live permissions)
  const modRef = parseModeratorSessionSubject(sub);
  if (!modRef) {
    return { ok: false, status: 401, code: "ADMIN_UNAUTHORIZED" };
  }

  const liveModerator = await verifyLiveModeratorSession(
    modRef.moderatorId,
    modRef.tokenVersion,
  );
  if (!liveModerator) {
    return { ok: false, status: 401, code: "ADMIN_UNAUTHORIZED" };
  }

  return {
    ok: true,
    writesEnabled: areAdminWritesEnabled(),
    actor: {
      role: "moderator",
      moderatorId: liveModerator.id,
      username: liveModerator.email,
      displayName: liveModerator.name,
      permissions: liveModerator.permissions,
    },
  };
}

const requestActorMemo = new WeakMap<object, Promise<ResolveAdminActorResult>>();

/**
 * Resolves the current Admin actor in Server Components via `cookies()`,
 * memoized per request cookie store so repeated checks share 1 cookie read.
 */
export const getRequestAdminActor = cache(
  async (): Promise<ResolveAdminActorResult> => {
    const cookieStore = await cookies();
    if (typeof cookieStore === "object" && cookieStore !== null) {
      const existing = requestActorMemo.get(cookieStore);
      if (existing) return existing;
      const rawToken = readMemoizedAdminCookieValue(cookieStore);
      const promise = resolveAdminActorFromToken(rawToken);
      requestActorMemo.set(cookieStore, promise);
      return promise;
    }
    const rawToken = readMemoizedAdminCookieValue(cookieStore);
    return resolveAdminActorFromToken(rawToken);
  },
);

/**
 * Server Component page permission gate.
 * - Throws `AdminConfigurationError` (503) if Admin is not configured.
 * - Redirects to `/admin/login` if unauthenticated / revoked.
 * - Returns `{ allowed: false, ... }` when authenticated but lacking `permission`
 *   so the page can render `<AdminAccessDenied />` without leaking any data.
 */
export async function requireAdminPermission(
  permission: AdminPermission,
): Promise<
  | {
      allowed: true;
      actor: AuthenticatedAdminActor;
      writesEnabled: boolean;
    }
  | {
      allowed: false;
      actor: AuthenticatedAdminActor;
      writesEnabled: boolean;
      firstAllowedRoute: string;
    }
> {
  const resolved = await getRequestAdminActor();
  if (!resolved.ok) {
    if (resolved.status === 503) {
      throw new AdminConfigurationError();
    }
    redirect("/admin/login");
  }

  const allowed = hasAdminPermission(
    resolved.actor.role,
    resolved.actor.permissions,
    permission,
  );

  if (!allowed) {
    return {
      allowed: false,
      actor: resolved.actor,
      writesEnabled: resolved.writesEnabled,
      firstAllowedRoute: resolveFirstPermittedAdminRoute(
        resolved.actor.role,
        resolved.actor.permissions,
      ),
    };
  }

  return {
    allowed: true,
    actor: resolved.actor,
    writesEnabled: resolved.writesEnabled,
  };
}

/**
 * Central API Route RBAC guard.
 * Enforces in strict order:
 * 1. Admin configuration presence (503).
 * 2. CSRF Origin validation when `mutation: true` (403).
 * 3. Session cookie verification + live moderator revocation check (401).
 * 4. Granular RBAC permission check (403 `ADMIN_PERMISSION_DENIED`).
 * 5. `ADMIN_WRITES_ENABLED` kill-switch when `mutation: true` (503).
 * 6. Rate limiting when `mutation: true` (429).
 */
export async function guardAdminApiPermission(
  request: Request,
  permission: AdminPermission,
  options: { mutation?: boolean; scope?: string } = {},
): Promise<
  | { ok: true; actor: AuthenticatedAdminActor }
  | { ok: false; response: Response }
> {
  const config = getAdminConfig();
  if (!config) {
    return { ok: false, response: jsonError(503, "ADMIN_NOT_CONFIGURED") };
  }

  if (options.mutation) {
    const origin = checkMutationOrigin(request, config.trustedOrigins);
    if (!origin.ok) {
      return { ok: false, response: jsonError(403, "ADMIN_CSRF_REJECTED") };
    }
  }

  const rawToken = readAdminSessionCookie(request.headers.get("cookie"));
  const resolved = await resolveAdminActorFromToken(rawToken);
  if (!resolved.ok) {
    return {
      ok: false,
      response: jsonError(resolved.status, resolved.code),
    };
  }

  if (
    !hasAdminPermission(
      resolved.actor.role,
      resolved.actor.permissions,
      permission,
    )
  ) {
    return {
      ok: false,
      response: jsonError(403, "ADMIN_PERMISSION_DENIED"),
    };
  }

  if (options.mutation) {
    if (!areAdminWritesEnabled()) {
      return { ok: false, response: jsonError(503, "ADMIN_WRITES_DISABLED") };
    }
    const client = getAdminClientIdentity(request);
    const verdict = consumeAdminMutationRateLimit({
      ip: client.key,
      username: resolved.actor.username,
      scope: options.scope ?? permission,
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
  }

  return { ok: true, actor: resolved.actor };
}
