"use client";

import { useEffect, useRef } from "react";
import { usePathname } from "next/navigation";
import Script from "next/script";
import { useSiteSettings } from "@/components/storefront/SiteSettingsProvider";
import { resolveMetaPixelId, trackPageView } from "@/lib/analytics";

/**
 * Loads Meta Pixel (`fbevents.js`) strictly when a numeric Pixel ID is
 * configured via `/admin/settings` (`metaPixelId`) or `NEXT_PUBLIC_META_PIXEL_ID`.
 * When unset, renders nothing and injects zero third-party scripts.
 */
export function MetaPixel() {
  const settings = useSiteSettings();
  // Pure derivation (no module mutation during render): a valid CMS Pixel ID wins,
  // otherwise `NEXT_PUBLIC_META_PIXEL_ID` is used, otherwise nothing loads.
  const pixelId = resolveMetaPixelId(settings.operations.metaPixelId);
  const pathname = usePathname();
  const isFirstRender = useRef(true);

  useEffect(() => {
    if (!pixelId) return;
    if (isFirstRender.current) {
      isFirstRender.current = false;
      return;
    }
    trackPageView();
  }, [pixelId, pathname]);

  if (!pixelId) {
    return null;
  }

  return (
    <Script id="jv-meta-pixel" strategy="afterInteractive">
      {`!function(f,b,e,v,n,t,s){if(f.fbq)return;n=f.fbq=function(){n.callMethod?n.callMethod.apply(n,arguments):n.queue.push(arguments)};if(!f._fbq)f._fbq=n;n.push=n;n.loaded=!0;n.version='2.0';n.queue=[];t=b.createElement(e);t.async=!0;t.src=v;s=b.getElementsByTagName(e)[0];s.parentNode.insertBefore(t,s)}(window,document,'script','https://connect.facebook.net/en_US/fbevents.js');fbq('init','${pixelId}');fbq('track','PageView');`}
    </Script>
  );
}

export default MetaPixel;
