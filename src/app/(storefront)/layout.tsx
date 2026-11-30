import type { Metadata, Viewport } from "next";
import type { CSSProperties } from "react";
import { cookies } from "next/headers";
import { Anton, Outfit } from "next/font/google";
import "../globals.css";
import { Header } from "@/components/Header";
import { Footer } from "@/components/Footer";
import { CartProvider } from "@/components/cart/CartProvider";
import { CartDrawer } from "@/components/cart/CartDrawer";
import { StorefrontPreloader } from "@/components/StorefrontPreloader";
import { SmoothScrollProvider } from "@/components/storefront/SmoothScrollProvider";
import { SiteSettingsProvider } from "@/components/storefront/SiteSettingsProvider";
import { SpsLiveEditorOverlay } from "@/components/storefront/SpsLiveEditorOverlay";
import { MotionProvider } from "@/components/motion/MotionProvider";
import { MetaPixel } from "@/components/analytics/MetaPixel";
import { WebVitalsMonitor } from "@/components/analytics/WebVitalsMonitor";
import { WhatsAppFloat } from "@/components/support/WhatsAppFloat";
import { hasAdminPermission } from "@/lib/admin-permissions";
import {
  HOME_DESCRIPTION,
  HOME_TITLE,
  resolveStorefrontRobots,
} from "@/lib/seo-metadata";
import { BRAND } from "@/lib/brand";
import { getRequestAdminActor } from "@/lib/server/admin/rbac";
import { ADMIN_SESSION_COOKIE } from "@/lib/server/admin/session";
import { fetchSiteSettings } from "@/lib/server/site-settings-service";
import { DEFAULT_SITE_SETTINGS } from "@/lib/site-settings-defaults";
import { buildProductionCanonicalUrl } from "@/lib/site-url";
import { resolveMetadataBase } from "@/lib/site-url";

/** Fonts are the Phase 1 design-system font pairing (owner decision): Anton
   (bold condensed sports display) + Outfit (clean geometric sans body/UI). */
const anton = Anton({ subsets: ["latin"], weight: "400", variable: "--font-display-base", display: "swap" });
const outfit = Outfit({ subsets: ["latin"], weight: ["400", "500", "600", "700"], variable: "--font-sans-base", display: "swap" });

/**
 * Shared storefront root metadata.
 * - `metadataBase` is omitted in production if no verified HTTPS domain is
 *   configured (never falls back to `http://localhost:3000`).
 * - `robots` fails closed to `noindex, nofollow` whenever `NEXT_PUBLIC_SITE_URL`
 *   is unset or invalid so temporary preview deployments are never indexed.
 * - Page-specific `openGraph`, `twitter`, and `alternates.canonical` are
 *   defined on each public route so child routes never inherit homepage URLs
 *   or titles.
 */
export function generateMetadata(): Metadata {
  const metadataBase = resolveMetadataBase();
  const canonical = buildProductionCanonicalUrl("/", {
    rawUrl: metadataBase?.href,
  });
  return {
    ...(metadataBase ? { metadataBase } : {}),
    title: {
      default: HOME_TITLE,
      template: "%s | Jersey Valley",
    },
    description: HOME_DESCRIPTION,
    robots: resolveStorefrontRobots(),
    ...(canonical ? { alternates: { canonical } } : {}),
    openGraph: {
      type: "website",
      locale: "en_US",
      siteName: BRAND.name,
      title: HOME_TITLE,
      description: HOME_DESCRIPTION,
      ...(canonical ? { url: canonical } : {}),
      images: [
        {
          url: "/images/hero-stadium.jpg",
          width: 1200,
          height: 630,
          alt: "Jersey Valley football stadium with cyan floodlights",
        },
      ],
    },
    twitter: {
      card: "summary_large_image",
      title: HOME_TITLE,
      description: HOME_DESCRIPTION,
      images: ["/images/hero-stadium.jpg"],
    },
  };
}

export const viewport: Viewport = {
  colorScheme: "light",
  themeColor: "#FFFFFF",
};

/**
 * Runs before first paint: marks the document when the branded preloader already
 * ran this session so `globals.css` can hide it instantly on repeat loads
 * (`data-jv-preloader="skip"`), with zero flash. The React component then reads
 * the same signal on mount and stays unmounted for the rest of the session.
 */
const PRELOADER_SESSION_GATE_SCRIPT = `try{if(sessionStorage.getItem("jv_intro_seen")==="1"){document.documentElement.dataset.jvPreloader="skip"}}catch(e){}`;

export default async function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const siteSettings = await fetchSiteSettings();

  let canEditCms = false;
  try {
    const cookieStore = await cookies();
    if (cookieStore.has(ADMIN_SESSION_COOKIE)) {
      const resolved = await getRequestAdminActor();
      if (resolved.ok) {
        canEditCms = hasAdminPermission(
          resolved.actor.role,
          resolved.actor.permissions,
          "cms:manage",
        );
      }
    }
  } catch {
    canEditCms = false;
  }

  const themeOverrides: Record<string, string> = {};
  if (
    siteSettings.theme.accentColor !== DEFAULT_SITE_SETTINGS.theme.accentColor
  ) {
    themeOverrides["--color-cyan"] = siteSettings.theme.accentColor;
  }
  if (
    siteSettings.theme.surfaceColor !== DEFAULT_SITE_SETTINGS.theme.surfaceColor
  ) {
    themeOverrides["--color-storm"] = siteSettings.theme.surfaceColor;
  }
  const bodyStyle =
    Object.keys(themeOverrides).length > 0
      ? (themeOverrides as CSSProperties)
      : undefined;

  return (
    // suppressHydrationWarning: the inline preloader-gate script below sets
    // `data-jv-preloader` on <html> BEFORE hydration (pre-paint CSS skip), so the
    // server-rendered <html> intentionally differs by that one attribute.
    // Scoped to this element only — child mismatches are still reported.
    <html
      lang="en"
      suppressHydrationWarning
      className={`${outfit.variable} ${anton.variable}`}
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: PRELOADER_SESSION_GATE_SCRIPT }} />
        <link rel="icon" type="image/svg+xml" href="/favicon.svg" />
        <link rel="icon" type="image/x-icon" href="/icon.svg" />
        <link rel="apple-touch-icon" type="image/svg+xml" href="/apple-touch-icon.svg" />
        <link rel="manifest" href="/site.webmanifest" />
      </head>
      <body
        style={bodyStyle}
        className="min-h-0 bg-paper text-ink font-sans antialiased"
      >
        {/* Skip-to-content link for keyboard / screen-reader users (WCAG 2.4.1). */}
        <a
          href="#main-content"
          className="sr-only focus:not-sr-only focus:absolute focus:top-5 focus:left-5 focus:z-[1001] focus:px-4 focus:py-2 focus:bg-cyan focus:text-storm focus:font-bold focus:rounded focus:outline-none focus:ring-2 focus:ring-offset-2"
        >
          Skip to main content
        </a>
        <SiteSettingsProvider settings={siteSettings}>
          <MotionProvider>
            <StorefrontPreloader />
            <CartProvider>
              <SmoothScrollProvider>
                <div className="flex min-h-screen flex-col">
                  <Header />
                  <main id="main-content" className="flex-1">{children}</main>
                  <Footer />
                </div>
                <CartDrawer />
                <WhatsAppFloat />
                <SpsLiveEditorOverlay canEditCms={canEditCms} />
                <MetaPixel />
                <WebVitalsMonitor />
              </SmoothScrollProvider>
            </CartProvider>
          </MotionProvider>
        </SiteSettingsProvider>
      </body>
    </html>
  );
}
