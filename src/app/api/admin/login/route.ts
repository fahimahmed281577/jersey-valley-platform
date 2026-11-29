import "server-only";

import {
  getAdminConfig,
  MAX_ADMIN_LOGIN_INPUT_LENGTH,
  normalizeAdminUsername,
} from "@/lib/server/admin/config";
import { checkMutationOrigin } from "@/lib/server/admin/guard";
import { getAdminClientIdentity } from "@/lib/server/admin/rate-limit";
import { attemptAdminLogin } from "@/lib/server/admin/login-service";
import { attemptModeratorLogin } from "@/lib/server/moderators-service";
import { isSupabaseConfigured } from "@/lib/supabase/server";
import {
  ADMIN_MAX_BODY_BYTES,
  jsonError,
  jsonOk,
  readJsonBody,
} from "@/lib/server/admin/http";

export const runtime = "nodejs";

type LoginPayload = {
  username: string;
  password: string;
};

function isLoginPayload(value: unknown): value is LoginPayload {
  if (
    typeof value !== "object" ||
    value === null ||
    Array.isArray(value)
  ) {
    return false;
  }

  const body = value as Record<string, unknown>;
  const normalizedUsername = normalizeAdminUsername(
    body.username,
    MAX_ADMIN_LOGIN_INPUT_LENGTH,
  );

  return (
    normalizedUsername !== null &&
    typeof body.password === "string" &&
    body.password.length > 0 &&
    body.password.length <= MAX_ADMIN_LOGIN_INPUT_LENGTH
  );
}

export async function POST(request: Request): Promise<Response> {
  try {
    const config = getAdminConfig();

    if (!config) {
      return jsonError(
        503,
        "ADMIN_NOT_CONFIGURED",
      );
    }

    const origin = checkMutationOrigin(
      request,
      config.trustedOrigins,
    );

    if (!origin.ok) {
      return jsonError(
        403,
        "ADMIN_CSRF_REJECTED",
      );
    }

    const body = await readJsonBody(request, {
      maxBytes: ADMIN_MAX_BODY_BYTES,
    });

    if (!body.ok) {
      return jsonError(
        body.status,
        body.error,
      );
    }

    if (!isLoginPayload(body.value)) {
      return jsonError(
        400,
        "ADMIN_INVALID_INPUT",
      );
    }

    const normalizedUsername = normalizeAdminUsername(
      body.value.username,
      MAX_ADMIN_LOGIN_INPUT_LENGTH,
    );

    if (normalizedUsername === null) {
      return jsonError(
        400,
        "ADMIN_INVALID_INPUT",
      );
    }

    const identity = getAdminClientIdentity(request);

    let result = attemptAdminLogin({
      username: normalizedUsername,
      password: body.value.password,
      ip: identity.key,
    });

    // If Owner credentials did not match (401) and Supabase is configured,
    // attempt active Moderator login (scrypt + timingSafeEqual).
    if (!result.ok && result.status === 401 && isSupabaseConfigured()) {
      const modResult = await attemptModeratorLogin({
        email: normalizedUsername,
        password: body.value.password,
        ip: identity.key,
      });
      if (modResult.ok) {
        result = modResult;
      }
    }

    if (!result.ok) {
      if (result.status === 429) {
        return jsonError(
          429,
          result.error,
          {
            retryAfterSeconds: result.retryAfterSeconds,
          },
          {
            "Retry-After": String(result.retryAfterSeconds),
          },
        );
      }

      return jsonError(
        result.status,
        result.error,
      );
    }

    return jsonOk(
      { ok: true },
      {
        headers: {
          "Set-Cookie": result.cookie,
        },
      },
    );
  } catch {
    return jsonError(
      500,
      "ADMIN_INTERNAL_ERROR",
    );
  }
}
