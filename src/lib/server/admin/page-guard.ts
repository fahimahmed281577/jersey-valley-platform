import "server-only";

import { cache } from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import {
  areAdminWritesEnabled,
  isAdminConfigured,
} from "@/lib/server/admin/config";
import { authenticateAdminToken, type AdminGuardResult } from "@/lib/server/admin/guard";
import { resolveProxyTrust } from "@/lib/server/admin/rate-limit";
import {
  ADMIN_SESSION_COOKIE,
  MAX_SESSION_LIFETIME_SECONDS,
} from "@/lib/server/admin/session";
import {
  parseModeratorSessionSubject,
  verifyLiveModeratorSession,
} from "@/lib/server/moderators-service";
import { getAdminConfig } from "@/lib/server/admin/config";
import { verifyAdminSessionToken } from "@/lib/server/admin/session";
import { isSupabaseConfigured } from "@/lib/supabase/server";
import { DELIVERY_ZONES } from "@/lib/delivery";

export type AdminCookieJar = {
  get(name: string): { value: string } | undefined;
};

export type AdminPanelAccess =
  | { status: "authenticated"; writesEnabled: boolean }
  | { status: "unauthenticated" }
  | { status: "not_configured" };

export type VerifiedAdminPanelAccess = {
  readonly status: "authenticated";
  readonly writesEnabled: boolean;
};

/**
 * Thrown by `requireAdminPanelAccess()` when required server-side Admin
 * environment configuration is missing or invalid (`503` fail-closed posture).
 * Distinct from unauthenticated redirects so configuration errors are never
 * converted into `/admin/login` redirects.
 */
export class AdminConfigurationError extends Error {
  readonly status = 503 as const;
  readonly code = "ADMIN_NOT_CONFIGURED" as const;

  constructor() {
    super("Admin panel configuration is missing or invalid (503 fail-closed).");
    this.name = "AdminConfigurationError";
  }
}

/**
 * Defensive fail-closed error thrown if `redirect("/admin/login")` ever failed
 * to throw in a non-standard execution environment.
 */
export class AdminUnauthenticatedError extends Error {
  readonly status = 401 as const;
  readonly code = "ADMIN_UNAUTHORIZED" as const;

  constructor() {
    super("Admin session is missing, expired, or invalid.");
    this.name = "AdminUnauthenticatedError";
  }
}

/**
 * Evaluates server-side access for `src/app/admin/(panel)/layout.tsx` and
 * `requireAdminPanelAccess()`.
 * Uses ONLY the existing `authenticateAdminToken()` implementation in `guard.ts`
 * and never exposes usernames, tokens, or secrets.
 */
export function evaluateAdminPanelAccess(
  cookieStore: AdminCookieJar,
): AdminPanelAccess {
  const rawToken = cookieStore.get(ADMIN_SESSION_COOKIE)?.value ?? null;
  const authResult: AdminGuardResult = authenticateAdminToken(
    rawToken && rawToken.trim().length > 0 ? rawToken.trim() : null,
  );

  if (!authResult.ok) {
    if (authResult.status === 503) {
      return { status: "not_configured" };
    }
    return { status: "unauthenticated" };
  }

  return {
    status: "authenticated",
    writesEnabled: areAdminWritesEnabled(),
  };
}

/**
 * Per-request weak memoization keyed strictly by the request-scoped `cookieStore`
 * object returned by Next.js `await cookies()`.
 *
 * - Combined with `React.cache()` below, repeated calls to `requireAdminPanelAccess()`
 *   within the same server request (e.g. `page.tsx` -> `*-service.ts` -> `pending-demand.ts`)
 *   evaluate the cookie and HMAC signature at most once.
 * - Because every HTTP request receives its own distinct `ReadonlyRequestCookies`
 *   instance and `WeakMap` holds no strong or global keys, results can NEVER be
 *   shared across independent requests or retained after a request completes.
 */
const requestCookieValueMemo = new WeakMap<object, string | null>();
const requestCookieStoreMemo = new WeakMap<object, AdminPanelAccess>();

/**
 * Reads `jv_admin_session` at most once per `cookieStore` instance so
 * `requireAdminPanelAccess()`, `getRequestAdminActor()`, and `requireAdminPermission()`
 * deduplicate to a single cookie lookup within a server request.
 */
export function readMemoizedAdminCookieValue(
  cookieStore: AdminCookieJar,
): string | null {
  if (requestCookieValueMemo.has(cookieStore)) {
    return requestCookieValueMemo.get(cookieStore) ?? null;
  }
  const raw = cookieStore.get(ADMIN_SESSION_COOKIE)?.value ?? null;
  requestCookieValueMemo.set(cookieStore, raw);
  return raw;
}

const readRequestAdminPanelAccess = cache(async (): Promise<AdminPanelAccess> => {
  const cookieStore = await cookies();
  if (typeof cookieStore === "object" && cookieStore !== null) {
    const existing = requestCookieStoreMemo.get(cookieStore);
    if (existing !== undefined) {
      return existing;
    }
    const rawToken = readMemoizedAdminCookieValue(cookieStore);
    const evaluated = evaluateAdminPanelAccess({
      get: (name) =>
        name === ADMIN_SESSION_COOKIE && rawToken !== null
          ? { value: rawToken }
          : undefined,
    });
    requestCookieStoreMemo.set(cookieStore, evaluated);
    return evaluated;
  }
  return evaluateAdminPanelAccess(cookieStore);
});

/**
 * Central Server-Only Data Access Layer (DAL) & Page Authentication Guard
 * (`JV-AUD-001` remediation).
 *
 * Must be awaited at the entry of every protected `(panel)` page and every
 * private Admin data-service function BEFORE any `supabaseRestRequest()` or
 * sensitive data serialization occurs.
 *
 * - Authenticated: returns `{ status: "authenticated", writesEnabled }` (zero secrets/tokens).
 * - Unconfigured (`503`): throws `AdminConfigurationError` (never redirects to `/admin/login`).
 * - Unauthenticated / expired / invalid signature: calls `redirect("/admin/login")`.
 */
export async function requireAdminPanelAccess(): Promise<VerifiedAdminPanelAccess> {
  const access = await readRequestAdminPanelAccess();

  if (access.status === "not_configured") {
    throw new AdminConfigurationError();
  }

  if (access.status === "unauthenticated") {
    // Allow live-verified Moderator tokens (`mod:<uuid>:v<n>`) without affecting
    // Owner fast-path or triggering DB calls for invalid/non-moderator tokens.
    const config = getAdminConfig();
    const cookieStore = await cookies();
    const rawToken = readMemoizedAdminCookieValue(cookieStore);
    if (config && rawToken && rawToken.trim().length > 0) {
      const verified = verifyAdminSessionToken(rawToken.trim(), config.signingKey);
      if (verified.ok) {
        const modRef = parseModeratorSessionSubject(verified.session.sub);
        if (modRef) {
          const liveMod = await verifyLiveModeratorSession(
            modRef.moderatorId,
            modRef.tokenVersion,
          );
          if (liveMod) {
            return Object.freeze({
              status: "authenticated" as const,
              writesEnabled: areAdminWritesEnabled(),
            });
          }
        }
      }
    }

    redirect("/admin/login");
    throw new AdminUnauthenticatedError();
  }

  return Object.freeze({
    status: "authenticated" as const,
    writesEnabled: access.writesEnabled,
  });
}

export type AdminLoginRouteAccess =
  | { status: "redirect_to_panel" }
  | { status: "render_login"; adminConfigured: boolean };

/**
 * Evaluates server-side access for `src/app/admin/(auth)/login/page.tsx`.
 * Valid sessions redirect to `/admin`; missing, expired, tampered, or
 * unconfigured states render the login page without any redirect loop.
 */
export function evaluateAdminLoginAccess(
  cookieStore: AdminCookieJar,
): AdminLoginRouteAccess {
  if (!isAdminConfigured()) {
    return { status: "render_login", adminConfigured: false };
  }

  const rawToken = cookieStore.get(ADMIN_SESSION_COOKIE)?.value ?? null;
  const authResult = authenticateAdminToken(
    rawToken && rawToken.trim().length > 0 ? rawToken.trim() : null,
  );

  if (authResult.ok) {
    return { status: "redirect_to_panel" };
  }

  return { status: "render_login", adminConfigured: true };
}

export type AdminSystemStatusSnapshot = {
  adminConfigured: boolean;
  supabaseConfigured: boolean;
  writesEnabled: boolean;
  trustedProxyEnabled: boolean;
  maxSessionLifetimeHours: number;
  deliveryZones: ReadonlyArray<{
    id: string;
    label: string;
    chargeBDT: number;
  }>;
};

/**
 * Builds a strictly local, secret-free configuration snapshot for `/admin/settings`.
 * Performs zero network or Supabase requests and surfaces zero secret values.
 */
export function getAdminSystemStatusSnapshot(): AdminSystemStatusSnapshot {
  return {
    adminConfigured: isAdminConfigured(),
    supabaseConfigured: isSupabaseConfigured(),
    writesEnabled: areAdminWritesEnabled(),
    trustedProxyEnabled: resolveProxyTrust() === "proxy",
    maxSessionLifetimeHours: MAX_SESSION_LIFETIME_SECONDS / 3600,
    deliveryZones: DELIVERY_ZONES.map((zone) => ({
      id: zone.id,
      label: zone.label,
      chargeBDT: zone.chargeBDT,
    })),
  };
}
