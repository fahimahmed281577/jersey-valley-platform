import { serializeJsonLd } from "@/lib/structured-data";

/**
 * Server-only JSON-LD script renderer.
 * Fails closed (`null`) when `data` is absent and escapes script-breaking
 * characters via `serializeJsonLd`.
 */
export function JsonLd({ data }: { data: Record<string, unknown> | null }) {
  if (!data) return null;
  return (
    <script
      type="application/ld+json"
      dangerouslySetInnerHTML={{ __html: serializeJsonLd(data) }}
    />
  );
}

export default JsonLd;
