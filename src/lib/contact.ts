/**
 * Store support-contact configuration.
 * ---------------------------------------------------------------------------
 * Configured with Jersey Valley's official store WhatsApp number (`01701454828`,
 * international `wa.me` format `8801701454828`). May be overridden via the
 * optional `NEXT_PUBLIC_WHATSAPP_NUMBER` environment variable.
 */
const DEFAULT_STORE_WHATSAPP_NUMBER = "8801701454828";

export const STORE_WHATSAPP_NUMBER =
  process.env.NEXT_PUBLIC_WHATSAPP_NUMBER?.trim() ||
  DEFAULT_STORE_WHATSAPP_NUMBER;

/** Default message used outside product pages. */
const DEFAULT_WHATSAPP_MESSAGE =
  "Hi Jersey Valley! I have a question about your jerseys.";

/**
 * Builds a `https://wa.me/<number>?text=<message>` deep link, or `null` when
 * no store WhatsApp number is configured (callers must not render the trigger).
 */
export function buildWhatsAppLink(
  message?: string,
  overrideNumber?: string,
): string | null {
  const effectiveNumber =
    overrideNumber && overrideNumber.trim().length > 0
      ? overrideNumber.trim()
      : STORE_WHATSAPP_NUMBER;
  const digits = effectiveNumber.replace(/\D/g, "");
  if (digits.length === 0) return null;
  const text = encodeURIComponent(
    message && message.trim().length > 0
      ? message.trim().slice(0, 300)
      : DEFAULT_WHATSAPP_MESSAGE,
  );
  return `https://wa.me/${digits}?text=${text}`;
}
