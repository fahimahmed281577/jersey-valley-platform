"use client";

import { useEffect, useState } from "react";
import { motion } from "framer-motion";
import { buildWhatsAppLink } from "@/lib/contact";
import { useSiteSettings } from "@/components/storefront/SiteSettingsProvider";
import { usePathname } from "next/navigation";

function WhatsAppGlyph({ className }: { className?: string }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      fill="currentColor"
      className={className}
    >
      <path d="M12.04 2c-5.46 0-9.91 4.45-9.91 9.91 0 1.75.46 3.45 1.32 4.95L2 22l5.25-1.38a9.87 9.87 0 0 0 4.79 1.22h.01c5.46 0 9.9-4.45 9.9-9.91 0-2.65-1.03-5.14-2.9-7.01A9.82 9.82 0 0 0 12.04 2Zm0 18.13h-.01a8.2 8.2 0 0 1-4.19-1.15l-.3-.18-3.12.82.83-3.04-.2-.31a8.2 8.2 0 0 1-1.26-4.38c0-4.54 3.7-8.24 8.25-8.24a8.2 8.2 0 0 1 5.83 2.42 8.18 8.18 0 0 1 2.41 5.83c0 4.54-3.7 8.23-8.24 8.23Zm4.52-6.16c-.25-.13-1.47-.72-1.69-.81-.23-.08-.39-.13-.56.13-.16.25-.64.81-.78.97-.15.17-.29.19-.54.06-.25-.12-1.05-.39-2-1.23-.74-.66-1.23-1.47-1.38-1.72-.14-.25-.01-.39.11-.51.11-.11.25-.29.37-.43.13-.15.17-.25.25-.42.08-.17.04-.31-.02-.44-.06-.12-.56-1.34-.76-1.84-.2-.48-.41-.42-.56-.43h-.48c-.17 0-.43.06-.66.31-.22.25-.86.85-.86 2.07 0 1.22.89 2.4 1.01 2.56.13.17 1.75 2.67 4.23 3.74.59.26 1.05.41 1.41.52.59.19 1.13.16 1.56.1.48-.07 1.47-.6 1.67-1.18.21-.58.21-1.07.15-1.18-.06-.1-.23-.16-.48-.29Z" />
    </svg>
  );
}

/**
 * Contextual floating WhatsApp help trigger (Phase 2).
 * ---------------------------------------------------------------------------
 * - Rendered ONLY when `STORE_WHATSAPP_NUMBER` is configured in
 *   `src/lib/contact.ts` (the project ships with zero invented contact details,
 *   so the default is an empty number = button never renders).
 * - On product pages the click-time message is pre-filled with the product
 *   title, current URL and the selected size (read live from the PDP DOM).
 * - Zero-overlap rule: on mobile product pages the PDP's sticky action bar
 *   sets `data-jv-pdp-bar="1"` on <html>, and `globals.css` lifts this button
 *   above the bar while it is visible.
 */
export function WhatsAppFloat() {
  const pathname = usePathname() ?? "/";
  const siteSettings = useSiteSettings();
  const cmsWhatsApp = siteSettings.operations.whatsappNumber;
  const [mounted, setMounted] = useState(false);
  const [revealed, setRevealed] = useState(false);

  useEffect(() => {
    setMounted(true);
    const timer = window.setTimeout(() => setRevealed(true), 1200);
    return () => window.clearTimeout(timer);
  }, []);

  if (!mounted) return null;

  const href = buildWhatsAppLink(undefined, cmsWhatsApp);
  if (href === null) return null;

  const isProductPage = pathname.startsWith("/products/");

  function handleClick(event: React.MouseEvent<HTMLAnchorElement>) {
    // Compose the message at click time so title/size are always current.
    let message: string | undefined;
    if (isProductPage) {
      const title =
        document
          .getElementById("pdp-product-title")
          ?.textContent?.trim() ?? null;
      const size =
        document
          .getElementById("pdp-selected-size-label")
          ?.textContent?.trim() ?? null;
      const url = window.location.href.split("?")[0];
      if (title) {
        message = `Hi Jersey Valley, I'm interested in ${title}${
          size ? ` (Size: ${size})` : ""
        }. ${url}`;
      }
    }
    const resolved = buildWhatsAppLink(message, cmsWhatsApp);
    if (resolved === null) return;
    event.preventDefault();
    window.open(resolved, "_blank", "noopener,noreferrer");
  }

  return (
    <motion.a
      href={href}
      onClick={handleClick}
      target="_blank"
      rel="noopener noreferrer"
      aria-label="Chat with Jersey Valley on WhatsApp"
      className="jv-wa-float jv-press inline-flex h-12 w-12 items-center justify-center rounded-full bg-[#1faa53] text-white shadow-[0_10px_24px_-8px_rgba(0,0,0,0.5)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan"
      initial={false}
      animate={{ opacity: revealed ? 1 : 0, scale: revealed ? 1 : 0.6, y: revealed ? 0 : 12 }}
      transition={{ duration: 0.32, ease: [0.22, 1, 0.36, 1] }}
      whileHover={{ scale: 1.08 }}
      whileTap={{ scale: 0.94 }}
    >
      <WhatsAppGlyph className="h-6 w-6" />
    </motion.a>
  );
}

export default WhatsAppFloat;
