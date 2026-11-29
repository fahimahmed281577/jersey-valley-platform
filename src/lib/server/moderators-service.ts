import "server-only";

import {
  sanitizeModeratorPermissions,
  type AdminModeratorRecord,
  type ModeratorPermission,
} from "@/lib/admin-permissions";
export type { AdminModeratorRecord };
import { getAdminConfig } from "@/lib/server/admin/config";
import {
  clearAdminLoginFailures,
  recordAdminLoginFailure,
  normalizeRateLimitUsername,
} from "@/lib/server/admin/rate-limit";
import { createAdminSessionCookie } from "@/lib/server/admin/session";
import {
  deriveStoredValue,
  verifyStoredValue,
} from "@/lib/server/admin/values";
import {
  isSupabaseConfigured,
  logSupabaseDiagnostic,
  supabaseRestRequest,
} from "@/lib/supabase/server";

const MOD_SUB_PATTERN =
  /^mod:([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}):v(\d{1,9})$/i;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type RawModeratorRow = {
  id: unknown;
  name: unknown;
  email: unknown;
  password_hash?: unknown;
  permissions: unknown;
  is_active: unknown;
  token_version: unknown;
  created_at: unknown;
  updated_at: unknown;
  last_login_at?: unknown;
};

export function buildModeratorSessionSubject(
  moderatorId: string,
  tokenVersion: number,
): string {
  return `mod:${moderatorId.trim().toLowerCase()}:v${Math.max(1, Math.floor(tokenVersion))}`;
}

export function parseModeratorSessionSubject(
  sub: string,
): { moderatorId: string; tokenVersion: number } | null {
  const match = MOD_SUB_PATTERN.exec(sub.trim());
  if (!match) return null;
  const tokenVersion = Number(match[2]);
  if (!Number.isSafeInteger(tokenVersion) || tokenVersion < 1) return null;
  return {
    moderatorId: match[1].toLowerCase(),
    tokenVersion,
  };
}

function mapModeratorRow(row: RawModeratorRow): AdminModeratorRecord | null {
  const id = typeof row.id === "string" ? row.id.trim().toLowerCase() : "";
  const name = typeof row.name === "string" ? row.name.trim() : "";
  const email = typeof row.email === "string" ? row.email.trim().toLowerCase() : "";
  const tokenVersion =
    typeof row.token_version === "number" && Number.isInteger(row.token_version)
      ? row.token_version
      : 1;
  const createdAt = typeof row.created_at === "string" ? row.created_at : "";
  const updatedAt = typeof row.updated_at === "string" ? row.updated_at : "";
  const lastLoginAt =
    typeof row.last_login_at === "string" && row.last_login_at.trim().length > 0
      ? row.last_login_at
      : null;

  if (!id || !name || !email) return null;

  return {
    id,
    name,
    email,
    permissions: sanitizeModeratorPermissions(row.permissions),
    isActive: row.is_active === true,
    tokenVersion,
    createdAt,
    updatedAt,
    lastLoginAt,
  };
}

/**
 * Verifies a moderator session live against `public.admin_moderators`.
 * Fails closed (`null`) if the moderator is suspended (`is_active = false`),
 * deleted, or their `token_version` no longer matches (instant revocation).
 */
export async function verifyLiveModeratorSession(
  moderatorId: string,
  expectedTokenVersion: number,
): Promise<AdminModeratorRecord | null> {
  if (!isSupabaseConfigured() || !UUID_PATTERN.test(moderatorId)) {
    return null;
  }

  const res = await supabaseRestRequest<RawModeratorRow[]>(
    `admin_moderators?id=eq.${encodeURIComponent(moderatorId)}&select=id,name,email,permissions,is_active,token_version,created_at,updated_at,last_login_at&limit=1`,
  );

  if (res.error || !Array.isArray(res.data) || res.data.length === 0) {
    return null;
  }

  const record = mapModeratorRow(res.data[0]);
  if (!record) return null;
  if (!record.isActive) return null;
  if (record.tokenVersion !== expectedTokenVersion) return null;

  return record;
}

/**
 * Attempts login for a database-backed Moderator account using `crypto.scrypt`
 * + `timingSafeEqual` (same approved scrypt policy as Owner).
 */
export async function attemptModeratorLogin(input: {
  email: string;
  password: string;
  ip: string | null;
}): Promise<
  | { ok: true; cookie: string; ttlSeconds: number }
  | { ok: false; status: 401; error: "ADMIN_INVALID_CREDENTIALS" }
> {
  const config = getAdminConfig();
  if (!config || !isSupabaseConfigured()) {
    return { ok: false, status: 401, error: "ADMIN_INVALID_CREDENTIALS" };
  }

  const cleanEmail = input.email.trim().toLowerCase();
  if (!EMAIL_PATTERN.test(cleanEmail)) {
    return { ok: false, status: 401, error: "ADMIN_INVALID_CREDENTIALS" };
  }

  const res = await supabaseRestRequest<RawModeratorRow[]>(
    `admin_moderators?email=eq.${encodeURIComponent(cleanEmail)}&is_active=eq.true&select=id,name,email,password_hash,permissions,is_active,token_version,created_at,updated_at,last_login_at&limit=1`,
  );

  if (res.error || !Array.isArray(res.data) || res.data.length === 0) {
    return { ok: false, status: 401, error: "ADMIN_INVALID_CREDENTIALS" };
  }

  const row = res.data[0];
  const storedHash =
    typeof row.password_hash === "string" ? row.password_hash : "";
  const record = mapModeratorRow(row);

  if (!record || !record.isActive || !verifyStoredValue(input.password, storedHash)) {
    recordAdminLoginFailure({
      ip: input.ip,
      username: normalizeRateLimitUsername(cleanEmail),
    });
    return { ok: false, status: 401, error: "ADMIN_INVALID_CREDENTIALS" };
  }

  clearAdminLoginFailures({
    ip: input.ip,
    username: normalizeRateLimitUsername(cleanEmail),
  });

  // Best-effort update of `last_login_at`
  void supabaseRestRequest(
    `admin_moderators?id=eq.${encodeURIComponent(record.id)}`,
    {
      method: "PATCH",
      body: JSON.stringify({ last_login_at: new Date().toISOString() }),
    },
  );

  const session = createAdminSessionCookie({
    username: buildModeratorSessionSubject(record.id, record.tokenVersion),
    signingKey: config.signingKey,
  });

  return {
    ok: true,
    cookie: session.cookie,
    ttlSeconds: session.ttlSeconds,
  };
}

export async function listAdminModerators(): Promise<
  | { ok: true; moderators: AdminModeratorRecord[] }
  | { ok: false; error: string; status: number }
> {
  if (!isSupabaseConfigured()) {
    return { ok: false, error: "ADMIN_DB_NOT_CONFIGURED", status: 503 };
  }

  const res = await supabaseRestRequest<RawModeratorRow[]>(
    "admin_moderators?select=id,name,email,permissions,is_active,token_version,created_at,updated_at,last_login_at&order=created_at.desc&limit=100",
    { quietMissingTable: true },
  );

  if (res.error || !Array.isArray(res.data)) {
    if (res.postgrestCode !== "PGRST205") {
      logSupabaseDiagnostic("admin-moderators-list", {
        status: res.status,
        postgrestCode: res.postgrestCode,
        message: res.error ?? "failed to list moderators",
      });
    }
    return { ok: false, error: "ADMIN_DB_UNAVAILABLE", status: 502 };
  }

  const moderators = res.data
    .map(mapModeratorRow)
    .filter((m): m is AdminModeratorRecord => m !== null);

  return { ok: true, moderators };
}

export async function createAdminModerator(input: {
  name: unknown;
  email: unknown;
  password: unknown;
  permissions: unknown;
}): Promise<
  | { ok: true; moderator: AdminModeratorRecord }
  | { ok: false; error: string; status: number }
> {
  if (!isSupabaseConfigured()) {
    return { ok: false, error: "ADMIN_DB_NOT_CONFIGURED", status: 503 };
  }

  const name = typeof input.name === "string" ? input.name.trim() : "";
  const email =
    typeof input.email === "string" ? input.email.trim().toLowerCase() : "";
  const password = typeof input.password === "string" ? input.password : "";
  const permissions = sanitizeModeratorPermissions(input.permissions);

  if (name.length < 2 || name.length > 80) {
    return { ok: false, error: "Name must be between 2 and 80 characters.", status: 400 };
  }
  if (!EMAIL_PATTERN.test(email) || email.length > 120) {
    return { ok: false, error: "Enter a valid moderator email address.", status: 400 };
  }
  if (password.length < 8 || password.length > 128) {
    return { ok: false, error: "Password must be between 8 and 128 characters.", status: 400 };
  }

  const passwordHash = deriveStoredValue(password);

  const res = await supabaseRestRequest<RawModeratorRow[]>(
    "admin_moderators?select=id,name,email,permissions,is_active,token_version,created_at,updated_at,last_login_at",
    {
      method: "POST",
      body: JSON.stringify({
        name,
        email,
        password_hash: passwordHash,
        permissions,
        is_active: true,
        token_version: 1,
      }),
    },
  );

  if (res.error || !Array.isArray(res.data) || res.data.length === 0) {
    if (res.postgrestCode === "23505" || res.status === 409) {
      return {
        ok: false,
        error: "A moderator account with that email already exists.",
        status: 409,
      };
    }
    logSupabaseDiagnostic("admin-moderators-create", {
      status: res.status,
      postgrestCode: res.postgrestCode,
      message: res.error ?? "failed to create moderator",
    });
    return { ok: false, error: "ADMIN_DB_UNAVAILABLE", status: 502 };
  }

  const created = mapModeratorRow(res.data[0]);
  if (!created) {
    return { ok: false, error: "ADMIN_DB_UNAVAILABLE", status: 502 };
  }

  return { ok: true, moderator: created };
}

export async function updateAdminModerator(
  moderatorId: string,
  input: {
    name?: unknown;
    permissions?: unknown;
    isActive?: unknown;
    newPassword?: unknown;
  },
): Promise<
  | { ok: true; moderator: AdminModeratorRecord }
  | { ok: false; error: string; status: number }
> {
  if (!isSupabaseConfigured()) {
    return { ok: false, error: "ADMIN_DB_NOT_CONFIGURED", status: 503 };
  }
  const cleanId = moderatorId.trim().toLowerCase();
  if (!UUID_PATTERN.test(cleanId)) {
    return { ok: false, error: "Invalid moderator ID.", status: 400 };
  }

  // Load current token_version so suspending or resetting password bumps it
  const existingRes = await supabaseRestRequest<RawModeratorRow[]>(
    `admin_moderators?id=eq.${encodeURIComponent(cleanId)}&select=id,name,email,permissions,is_active,token_version,created_at,updated_at,last_login_at&limit=1`,
  );
  if (
    existingRes.error ||
    !Array.isArray(existingRes.data) ||
    existingRes.data.length === 0
  ) {
    return { ok: false, error: "Moderator not found.", status: 404 };
  }

  const current = mapModeratorRow(existingRes.data[0]);
  if (!current) {
    return { ok: false, error: "Moderator not found.", status: 404 };
  }

  const patch: Record<string, unknown> = {
    updated_at: new Date().toISOString(),
  };
  let shouldBumpVersion = false;

  if (typeof input.name === "string") {
    const cleanName = input.name.trim();
    if (cleanName.length < 2 || cleanName.length > 80) {
      return { ok: false, error: "Name must be between 2 and 80 characters.", status: 400 };
    }
    patch.name = cleanName;
  }

  if (input.permissions !== undefined) {
    patch.permissions = sanitizeModeratorPermissions(input.permissions);
  }

  if (typeof input.isActive === "boolean") {
    patch.is_active = input.isActive;
    if (input.isActive !== current.isActive) {
      shouldBumpVersion = true;
    }
  }

  if (typeof input.newPassword === "string" && input.newPassword.length > 0) {
    if (input.newPassword.length < 8 || input.newPassword.length > 128) {
      return {
        ok: false,
        error: "New password must be between 8 and 128 characters.",
        status: 400,
      };
    }
    patch.password_hash = deriveStoredValue(input.newPassword);
    shouldBumpVersion = true;
  }

  if (shouldBumpVersion) {
    patch.token_version = current.tokenVersion + 1;
  }

  const updateRes = await supabaseRestRequest<RawModeratorRow[]>(
    `admin_moderators?id=eq.${encodeURIComponent(cleanId)}&select=id,name,email,permissions,is_active,token_version,created_at,updated_at,last_login_at`,
    {
      method: "PATCH",
      body: JSON.stringify(patch),
    },
  );

  if (
    updateRes.error ||
    !Array.isArray(updateRes.data) ||
    updateRes.data.length === 0
  ) {
    return { ok: false, error: "ADMIN_DB_UNAVAILABLE", status: 502 };
  }

  const updated = mapModeratorRow(updateRes.data[0]);
  if (!updated) {
    return { ok: false, error: "ADMIN_DB_UNAVAILABLE", status: 502 };
  }
  return { ok: true, moderator: updated };
}

export async function deleteAdminModerator(
  moderatorId: string,
): Promise<{ ok: true } | { ok: false; error: string; status: number }> {
  if (!isSupabaseConfigured()) {
    return { ok: false, error: "ADMIN_DB_NOT_CONFIGURED", status: 503 };
  }
  const cleanId = moderatorId.trim().toLowerCase();
  if (!UUID_PATTERN.test(cleanId)) {
    return { ok: false, error: "Invalid moderator ID.", status: 400 };
  }

  const res = await supabaseRestRequest<RawModeratorRow[]>(
    `admin_moderators?id=eq.${encodeURIComponent(cleanId)}&select=id`,
    { method: "DELETE" },
  );

  if (res.error) {
    return { ok: false, error: "ADMIN_DB_UNAVAILABLE", status: 502 };
  }
  return { ok: true };
}
