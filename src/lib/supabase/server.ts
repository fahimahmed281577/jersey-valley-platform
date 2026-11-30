/**
 * SERVER-ONLY SUPABASE POSTGRESQL REST ADAPTER
 * ---------------------------------------------------------------------------
 * Connects Next.js Route Handlers to Supabase PostgreSQL via PostgREST using
 * environment variables (`NEXT_PUBLIC_SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY`).
 *
 * Security Rules:
 *   - Enforced with `import "server-only"` (the official Next.js guard), so the
 *     production build FAILS if this module is ever pulled into a Client
 *     Component bundle. Next.js aliases the `server-only` marker package
 *     internally, so no extra dependency is installed.
 *   - This module is imported exclusively from server-side code (Route Handlers
 *     and `src/lib/server/*`). Client Components must never import it.
 *   - Never hardcodes credentials or exposes `SUPABASE_SERVICE_ROLE_KEY`.
 *   - Raw PostgREST / PostgreSQL error text is logged on the server only and is
 *     never returned to the browser. Callers receive a generic error code they
 *     map to a user-safe message (see JV-P4-004).
 *   - Provides `isSupabaseConfigured()` so the application can cleanly detect
 *     whether live Supabase credentials are configured or whether the app is
 *     operating in Conceptual UI Demonstration Mode.
 */
import "server-only";
export type SupabaseServerConfig = {
  url: string;
  serviceRoleKey: string;
};
export const SUPABASE_ERROR_NOT_CONFIGURED = "SUPABASE_NOT_CONFIGURED";
export const SUPABASE_ERROR_REQUEST_FAILED = "SUPABASE_REQUEST_FAILED";
export const SUPABASE_ERROR_UNAVAILABLE = "SUPABASE_UNAVAILABLE";
export type SupabaseRestResult<T> = {
  data: T | null;
  /** Stable, non-sensitive error code. Never contains database details. */
  error: string | null;
  status: number;
  /** Generic PostgREST/SQLSTATE code (e.g. PGRST202, 23505) used for branching only. */
  postgrestCode?: string | null;
  /** Server-side diagnostic message (not returned to clients). */
  message?: string | null;
  /**
   * Exact total row count parsed from PostgREST `Content-Range` denominator
   * (when caller sends `Prefer: count=exact`), or `null` when unavailable/malformed.
   */
  totalCount?: number | null;
};
const MAX_DIAGNOSTIC_MESSAGE = 300;
/**
 * Parses the exact total count denominator from a PostgREST `Content-Range` header.
 *
 * Supported formats:
 *   - `0-0/12500`   -> 12500
 *   - `0-999/6250`  -> 6250
 *   - `*\u002f0`     -> 0     (`* / 0` without spaces)
 *   - `*\u002f12500` -> 12500 (`* / 12500` without spaces)
 *   - `items 0-9/50` -> 50
 *
 * Returns `null` when missing, unknown (`0-9/*`), inverted (`10-5/20`),
 * range-only (`0-999`), negative, non-integer, or unsafe. Never throws.
 */
const CONTENT_RANGE_PATTERN = /^(?:[A-Za-z]+\s+)?(\d+-\d+|\*)\/(\d+)$/;
export function parseContentRangeTotal(
  headerValue: string | null | undefined,
): number | null {
  if (typeof headerValue !== "string") return null;
  const trimmed = headerValue.trim();
  if (trimmed.length === 0) return null;
  const match = CONTENT_RANGE_PATTERN.exec(trimmed);
  if (!match) return null;
  const rangePart = match[1];
  const totalPart = match[2];
  if (rangePart !== "*") {
    const [startStr, endStr] = rangePart.split("-");
    const start = Number(startStr);
    const end = Number(endStr);
    if (
      !Number.isSafeInteger(start) ||
      !Number.isSafeInteger(end) ||
      start < 0 ||
      end < start
    ) {
      return null;
    }
  }
  const total = Number(totalPart);
  if (!Number.isSafeInteger(total) || total < 0) {
    return null;
  }
  return total;
}
/**
 * Redacts customer-identifying data from diagnostics:
 *  - Bangladesh mobile numbers (01XXXXXXXXX / +8801XXXXXXXXX)
 *  - Anything that looks like a bearer token or API key
 */
function redactDiagnostic(input: string): string {
  return input
    .replace(/\+?8801[3-9][0-9]{8}/g, "[redacted-phone]")
    .replace(/01[3-9][0-9]{8}/g, "[redacted-phone]")
    .replace(/\b(sb_secret|sb_publishable|eyJ)[A-Za-z0-9_\-.]{8,}/g, "[redacted-key]")
    .replace(/Authorization:\s*\S+(?:\s+\S+)?/gi, "Authorization: [redacted]")
    .replace(/\bBearer\s+\S+/gi, "Bearer [redacted]")
    .replace(/\s+/g, " ")
    .slice(0, MAX_DIAGNOSTIC_MESSAGE);
}
/**
 * Server-side diagnostic log. Detailed database errors stay in the server logs
 * only; the HTTP response always uses a generic user-safe message.
 */
export function logSupabaseDiagnostic(
  scope: string,
  detail: {
    status?: number;
    postgrestCode?: string | null;
    message?: string;
  },
): void {
  const parts = [`[supabase:${scope}]`];
  if (typeof detail.status === "number") parts.push(`status=${detail.status}`);
  if (detail.postgrestCode) parts.push(`code=${detail.postgrestCode}`);
  if (detail.message) parts.push(`message=${redactDiagnostic(detail.message)}`);
  console.error(parts.join(" "));
}
export function getSupabaseServerConfig(): SupabaseServerConfig | null {
  const rawUrl = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const rawKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (!rawUrl || !rawKey) {
    return null;
  }
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
      return null;
    }
    return {
      url: rawUrl.replace(/\/+$/, ""),
      serviceRoleKey: rawKey,
    };
  } catch {
    return null;
  }
}
export function isSupabaseConfigured(): boolean {
  return getSupabaseServerConfig() !== null;
}
const POSTGREST_CODE_PATTERN = /^[A-Za-z0-9]{5,12}$/;
function extractPostgrestCode(body: unknown): string | null {
  if (!body || typeof body !== "object") return null;
  const code = (body as { code?: unknown }).code;
  return typeof code === "string" && POSTGREST_CODE_PATTERN.test(code) ? code : null;
}
function extractPostgrestMessage(body: unknown): string {
  if (!body || typeof body !== "object") return "";
  const record = body as { message?: unknown; details?: unknown; hint?: unknown };
  return [record.message, record.details, record.hint]
    .filter((part): part is string => typeof part === "string" && part.length > 0)
    .join(" | ");
}
export async function supabaseRestRequest<T>(
  pathAndQuery: string,
  init: RequestInit & {
    quietMissingTable?: boolean;
    revalidateSeconds?: number;
  } = {},
): Promise<SupabaseRestResult<T>> {
  const { quietMissingTable, revalidateSeconds, ...fetchInit } = init;
  const config = getSupabaseServerConfig();
  if (!config) {
    return {
      data: null,
       error: SUPABASE_ERROR_NOT_CONFIGURED,
       status: 503,
       postgrestCode: null,
       totalCount: null,
       message: null,
    };
  }
  const endpoint = `${config.url}/rest/v1/${pathAndQuery.replace(/^\/+/, "")}`;
  const headers = new Headers(fetchInit.headers);
  headers.set("apikey", config.serviceRoleKey);
  headers.set("Authorization", `Bearer ${config.serviceRoleKey}`);
  headers.set("Content-Type", "application/json");
  if (!headers.has("Prefer")) {
    headers.set("Prefer", "return=representation");
  }
  const isReadRequest =
    !fetchInit.method || fetchInit.method.toUpperCase() === "GET";
  const useRevalidate =
    isReadRequest &&
    typeof revalidateSeconds === "number" &&
    revalidateSeconds > 0;
  let response: Response;
  let text: string;
  try {
    response = await fetch(endpoint, {
      ...fetchInit,
      headers,
      ...(useRevalidate
        ? { next: { revalidate: revalidateSeconds } }
        : { cache: "no-store" }),
    });
    text = await response.text();
  } catch (err) {
    logSupabaseDiagnostic("network", {
      status: 503,
      message: err instanceof Error ? err.message : "unexpected network failure",
    });
    return {
      data: null,
       error: SUPABASE_ERROR_UNAVAILABLE,
       status: 503,
       postgrestCode: null,
       totalCount: null,
       message: null,
    };
  }
  let parsed: unknown = null;
  if (text) {
    try {
      parsed = JSON.parse(text) as unknown;
    } catch {
      logSupabaseDiagnostic("parse", {
        status: response.status,
        message: "response was not valid JSON",
      });
    }
  }
  if (!response.ok) {
    const postgrestCode = extractPostgrestCode(parsed);
    const detailMessage = extractPostgrestMessage(parsed) || "no error message";
    if (!(quietMissingTable && postgrestCode === "PGRST205")) {
      logSupabaseDiagnostic(fetchInit.method === "POST" ? "write" : "read", {
        status: response.status,
        postgrestCode,
        message: detailMessage,
      });
    }
    return {
      data: null,
      error: SUPABASE_ERROR_REQUEST_FAILED,
      // Preserve useful HTTP semantics for server-side branching (404 = unknown
      // RPC/table, 409 = constraint conflict, 503 = upstream failure).
      status:
        response.status === 404 || response.status === 409 ? response.status : 502,
       postgrestCode,
       totalCount: null,
       message: detailMessage,
    };
  }
  const totalCount = parseContentRangeTotal(
    response.headers.get("content-range"),
  );
  return {
    data: (parsed as T) ?? null,
    error: null,
    status: response.status,
    postgrestCode: null,
    totalCount,
  };
}

export type SupabaseStorageUploadResult =
  | { ok: true; publicUrl: string; objectPath: string }
  | { ok: false; error: string; status: number };

/**
 * Uploads binary image bytes to a Supabase Storage bucket using the server-only
 * `SUPABASE_SERVICE_ROLE_KEY`. Defaults to `x-upsert: false` (never overwrites
 * unless explicitly requested for idempotent bucket-to-bucket transitions).
 */
export async function supabaseStorageUpload(params: {
  bucket: string;
  objectPath: string;
  bytes: Uint8Array;
  contentType: string;
  upsert?: boolean;
}): Promise<SupabaseStorageUploadResult> {
  const config = getSupabaseServerConfig();
  if (!config) {
    return { ok: false, error: SUPABASE_ERROR_NOT_CONFIGURED, status: 503 };
  }

  const cleanBucket = params.bucket.replace(/^\/+|\/+$/g, "");
  const cleanPath = params.objectPath.replace(/^\/+/, "");
  const endpoint = `${config.url}/storage/v1/object/${cleanBucket}/${cleanPath}`;

  try {
    const response = await fetch(endpoint, {
      method: "POST",
      headers: {
        apikey: config.serviceRoleKey,
        Authorization: `Bearer ${config.serviceRoleKey}`,
        "Content-Type": params.contentType,
        "x-upsert": params.upsert === true ? "true" : "false",
      },
      body: Buffer.from(params.bytes),
      cache: "no-store",
    });

    if (!response.ok) {
      const text = await response.text().catch(() => "");
      logSupabaseDiagnostic("storage-upload", {
        status: response.status,
        message: text || "storage upload failed",
      });
      return {
        ok: false,
        error: SUPABASE_ERROR_REQUEST_FAILED,
        status: response.status === 409 ? 409 : 502,
      };
    }

    const publicUrl = `${config.url}/storage/v1/object/public/${cleanBucket}/${cleanPath}`;
    return { ok: true, publicUrl, objectPath: cleanPath };
  } catch (err) {
    logSupabaseDiagnostic("storage-upload-network", {
      status: 503,
      message: err instanceof Error ? err.message : "storage network failure",
    });
    return { ok: false, error: SUPABASE_ERROR_UNAVAILABLE, status: 503 };
  }
}

export type SupabaseStorageDownloadResult =
  | { ok: true; bytes: Uint8Array; contentType: string }
  | { ok: false; error: string; status: number };

/**
 * Downloads an object from a private or public Supabase Storage bucket using
 * the server-only service-role key (used for controlled publish/unpublish moves).
 */
export async function supabaseStorageDownload(params: {
  bucket: string;
  objectPath: string;
}): Promise<SupabaseStorageDownloadResult> {
  const config = getSupabaseServerConfig();
  if (!config) {
    return { ok: false, error: SUPABASE_ERROR_NOT_CONFIGURED, status: 503 };
  }

  const cleanBucket = params.bucket.replace(/^\/+|\/+$/g, "");
  const cleanPath = params.objectPath.replace(/^\/+/, "");
  const endpoint = `${config.url}/storage/v1/object/authenticated/${cleanBucket}/${cleanPath}`;

  try {
    const response = await fetch(endpoint, {
      method: "GET",
      headers: {
        apikey: config.serviceRoleKey,
        Authorization: `Bearer ${config.serviceRoleKey}`,
      },
      cache: "no-store",
    });

    if (!response.ok) {
      logSupabaseDiagnostic("storage-download", {
        status: response.status,
        message: "storage object download failed",
      });
      return {
        ok: false,
        error: SUPABASE_ERROR_REQUEST_FAILED,
        status: response.status === 404 ? 404 : 502,
      };
    }

    const bytes = new Uint8Array(await response.arrayBuffer());
    const contentType =
      response.headers.get("content-type")?.split(";")[0]?.trim() ||
      "application/octet-stream";
    return { ok: true, bytes, contentType };
  } catch (err) {
    logSupabaseDiagnostic("storage-download-network", {
      status: 503,
      message: err instanceof Error ? err.message : "storage download network failure",
    });
    return { ok: false, error: SUPABASE_ERROR_UNAVAILABLE, status: 503 };
  }
}

export type SupabaseStorageSignedUrlResult =
  | { ok: true; signedUrl: string }
  | { ok: false; error: string; status: number };

/**
 * Generates a short-lived signed URL for authenticated Admin previews of
 * private-bucket draft/archived product images.
 */
export async function supabaseStorageCreateSignedUrl(params: {
  bucket: string;
  objectPath: string;
  expiresInSeconds?: number;
}): Promise<SupabaseStorageSignedUrlResult> {
  const config = getSupabaseServerConfig();
  if (!config) {
    return { ok: false, error: SUPABASE_ERROR_NOT_CONFIGURED, status: 503 };
  }

  const cleanBucket = params.bucket.replace(/^\/+|\/+$/g, "");
  const cleanPath = params.objectPath.replace(/^\/+/, "");
  const expiresIn = Math.max(
    30,
    Math.min(900, Math.floor(params.expiresInSeconds ?? 300)),
  );
  const endpoint = `${config.url}/storage/v1/object/sign/${cleanBucket}/${cleanPath}`;

  try {
    const response = await fetch(endpoint, {
      method: "POST",
      headers: {
        apikey: config.serviceRoleKey,
        Authorization: `Bearer ${config.serviceRoleKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ expiresIn }),
      cache: "no-store",
    });

    if (!response.ok) {
      logSupabaseDiagnostic("storage-sign", {
        status: response.status,
        message: "storage signed URL generation failed",
      });
      return {
        ok: false,
        error: SUPABASE_ERROR_REQUEST_FAILED,
        status: response.status === 404 ? 404 : 502,
      };
    }

    const body = (await response.json().catch(() => null)) as {
      signedURL?: string;
      signedUrl?: string;
    } | null;
    const rawSigned = body?.signedURL ?? body?.signedUrl ?? "";
    if (!rawSigned) {
      return { ok: false, error: SUPABASE_ERROR_REQUEST_FAILED, status: 502 };
    }
    const signedUrl = rawSigned.startsWith("http")
      ? rawSigned
      : `${config.url}/storage/v1${rawSigned.startsWith("/") ? "" : "/"}${rawSigned}`;
    return { ok: true, signedUrl };
  } catch (err) {
    logSupabaseDiagnostic("storage-sign-network", {
      status: 503,
      message: err instanceof Error ? err.message : "storage sign network failure",
    });
    return { ok: false, error: SUPABASE_ERROR_UNAVAILABLE, status: 503 };
  }
}

/**
 * Deletes an object from Supabase Storage using the server-only service-role key.
 */
export async function supabaseStorageDelete(params: {
  bucket: string;
  objectPath: string;
}): Promise<{ ok: boolean; status: number }> {
  const config = getSupabaseServerConfig();
  if (!config) return { ok: false, status: 503 };

  const cleanBucket = params.bucket.replace(/^\/+|\/+$/g, "");
  const cleanPath = params.objectPath.replace(/^\/+/, "");
  const endpoint = `${config.url}/storage/v1/object/${cleanBucket}/${cleanPath}`;

  try {
    const response = await fetch(endpoint, {
      method: "DELETE",
      headers: {
        apikey: config.serviceRoleKey,
        Authorization: `Bearer ${config.serviceRoleKey}`,
      },
      cache: "no-store",
    });
    if (!response.ok && response.status !== 404) {
      logSupabaseDiagnostic("storage-delete", {
        status: response.status,
        message: "storage object delete failed",
      });
      return { ok: false, status: response.status };
    }
    return { ok: true, status: response.status };
  } catch (err) {
    logSupabaseDiagnostic("storage-delete-network", {
      status: 503,
      message: err instanceof Error ? err.message : "storage delete network failure",
    });
    return { ok: false, status: 503 };
  }
}
