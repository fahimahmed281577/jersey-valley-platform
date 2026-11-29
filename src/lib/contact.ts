/**
 * Store support-contact configuration.
 * ---------------------------------------------------------------------------
 * Jersey Valley ships with ZERO invented contact details (see Footer). The
 * WhatsApp help trigger therefore stays hidden until a real number is placed
 * in this one constant — the single, documented place to configure it.
 *
 * Set `STORE_WHATSAPP_NUMBER` to the store's WhatsApp number in international
 * format WITHOUT the leading "+" (e.g. "8801712345678"). Leave it empty (the
 * default) to keep the floating button unrendered everywhere.
 */
export const STORE_WHATSAPP_NUMBER = "";

/** Default message used outside product pages. */
const DEFAULT_WHATSAPP_MESSAGE =
  "Hi Jersey Valley! I have a question about your jerseys.";

/**
 * Builds a `https://wa.me/<number>?text=<message>` deep link, or `null` when
 * no store WhatsApp number is configured (callers must not render the trigger).
 */
export function buildWhatsAppLink(message?: string): string | null {
  const digits = STORE_WHATSAPP_NUMBER.replace(/\D/g, "");
  if (digits.length === 0) return null;
  const text = encodeURIComponent(
    message && message.trim().length > 0
      ? message.trim().slice(0, 300)
      : DEFAULT_WHATSAPP_MESSAGE,
  );
  return `https://wa.me/${digits}?text=${text}`;
}
