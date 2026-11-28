import "server-only";

export const ADMIN_MAX_BODY_BYTES = 4_096;

export const ADMIN_NO_STORE_HEADERS: Record<string, string> = {
  "Cache-Control": "private, no-store, max-age=0",
  Pragma: "no-cache",
  Vary: "Cookie",
};

export type JsonBodyResult =
  | { ok: true; value: unknown }
  | {
      ok: false;
      status: 400 | 413;
      error: "ADMIN_INVALID_INPUT" | "ADMIN_BODY_TOO_LARGE";
    };

export async function readJsonBody(
  request: Request,
  options: { maxBytes?: number } = {},
): Promise<JsonBodyResult> {
  const maxBytes = options.maxBytes ?? ADMIN_MAX_BODY_BYTES;

  if (
    !Number.isSafeInteger(maxBytes) ||
    maxBytes < 1 ||
    maxBytes > 65_536
  ) {
    throw new RangeError("Invalid JSON body size limit");
  }

  const contentType = request.headers.get("content-type") ?? "";

  if (!/^application\/json(?:\s*;|$)/i.test(contentType)) {
    return {
      ok: false,
      status: 400,
      error: "ADMIN_INVALID_INPUT",
    };
  }

  const declaredLength = request.headers.get("content-length");

  if (declaredLength !== null) {
    const trimmed = declaredLength.trim();
    if (!/^\d+$/.test(trimmed)) {
      return {
        ok: false,
        status: 400,
        error: "ADMIN_INVALID_INPUT",
      };
    }

    if (Number(trimmed) > maxBytes) {
      return {
        ok: false,
        status: 413,
        error: "ADMIN_BODY_TOO_LARGE",
      };
    }
  }

  if (!request.body) {
    return {
      ok: false,
      status: 400,
      error: "ADMIN_INVALID_INPUT",
    };
  }

  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();

      if (done) break;

      totalBytes += value.byteLength;

      if (totalBytes > maxBytes) {
        await reader.cancel().catch(() => undefined);

        return {
          ok: false,
          status: 413,
          error: "ADMIN_BODY_TOO_LARGE",
        };
      }

      chunks.push(value);
    }
  } catch {
    return {
      ok: false,
      status: 400,
      error: "ADMIN_INVALID_INPUT",
    };
  } finally {
    reader.releaseLock();
  }

  try {
    const body = new Uint8Array(totalBytes);
    let offset = 0;

    for (const chunk of chunks) {
      body.set(chunk, offset);
      offset += chunk.byteLength;
    }

    const text = new TextDecoder("utf-8", {
      fatal: true,
    }).decode(body);

    return {
      ok: true,
      value: JSON.parse(text) as unknown,
    };
  } catch {
    return {
      ok: false,
      status: 400,
      error: "ADMIN_INVALID_INPUT",
    };
  }
}

function mergeHeaders(extra?: HeadersInit): Headers {
  const headers = new Headers(ADMIN_NO_STORE_HEADERS);
  headers.set("Content-Type", "application/json; charset=utf-8");

  if (extra) {
    const incoming = new Headers(extra);
    incoming.forEach((value, key) => {
      headers.set(key, value);
    });
  }

  return headers;
}

export function jsonOk(
  data: Record<string, unknown>,
  init: ResponseInit = {},
): Response {
  return new Response(JSON.stringify(data), {
    ...init,
    status: init.status ?? 200,
    headers: mergeHeaders(init.headers),
  });
}

export function jsonError(
  status: number,
  error: string,
  extra: Record<string, unknown> = {},
  headers: HeadersInit = {},
): Response {
  return new Response(
    JSON.stringify({
      ok: false,
      error,
      ...extra,
    }),
    {
      status,
      headers: mergeHeaders(headers),
    },
  );
}
