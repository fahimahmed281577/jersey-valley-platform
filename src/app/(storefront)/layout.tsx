import type { Metadata, Viewport } from "next";
import { Anton, Outfit } from "next/font/google";
import "../globals.css";
import { Header } from "@/components/Header";
import { Footer } from "@/components/Footer";
import { CartProvider } from "@/components/cart/CartProvider";
import { CartDrawer } from "@/components/cart/CartDrawer";
import { IntroLoaderOverlay } from "@/components/intro/IntroLoaderOverlay";
import { SmoothScrollProvider } from "@/components/storefront/SmoothScrollProvider";
import { SiteSettingsProvider } from "@/components/storefront/SiteSettingsProvider";
import { MotionProvider } from "@/components/motion/MotionProvider";
import { MetaPixel } from "@/components/analytics/MetaPixel";
import { WhatsAppFloat } from "@/components/support/WhatsAppFloat";
import {
  HOME_DESCRIPTION,
  HOME_TITLE,
  resolveStorefrontRobots,
} from "@/lib/seo-metadata";
import { fetchSiteSettings } from "@/lib/server/site-settings-service";
import { resolveMetadataBase } from "@/lib/site-url";
import { SpeedInsights } from "@vercel/speed-insights/next";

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
  return {
    ...(metadataBase ? { metadataBase } : {}),
    title: {
      default: HOME_TITLE,
      template: "%s | Jersey Valley",
    },
    description: HOME_DESCRIPTION,
    robots: resolveStorefrontRobots(),
  };
}

export const viewport: Viewport = {
  colorScheme: "light",
  themeColor: "#FFFFFF",
};

/**
 * Runs before first paint: marks the document when the branded intro already
 * ran this session so `globals.css` can hide it instantly on repeat loads
 * (`data-jv-intro="skip"`), with zero flash. The React component then reads
 * the same signal on mount and stays unmounted for the rest of the session.
 */
const INTRO_SESSION_GATE_SCRIPT = `try{if(sessionStorage.getItem("jv-intro-shown")==="1"){document.documentElement.dataset.jvIntro="skip"}}catch(e){}`;

export default async function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const siteSettings = await fetchSiteSettings();

  return (
    // suppressHydrationWarning: the inline intro-gate script below sets
    // `data-jv-intro` on <html> BEFORE hydration (pre-paint CSS skip), so the
    // server-rendered <html> intentionally differs by that one attribute.
    // Scoped to this element only — child mismatches are still reported.
    <html
      lang="en"
      suppressHydrationWarning
      className={`${outfit.variable} ${anton.variable}`}
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: INTRO_SESSION_GATE_SCRIPT }} />
      </head>
      <body className="min-h-0 bg-paper text-ink font-sans antialiased">
        <SiteSettingsProvider settings={siteSettings}>
          <MotionProvider>
            <IntroLoaderOverlay />
            <CartProvider>
              <SmoothScrollProvider>
                <div className="flex min-h-screen flex-col">
                  <Header />
                  <main className="flex-1">{children}</main>
                  <Footer />
                </div>
                <CartDrawer />
                <WhatsAppFloat />
                <MetaPixel />
              </SmoothScrollProvider>
            </CartProvider>
          </MotionProvider>
        </SiteSettingsProvider>
        <SpeedInsights />
      </body>
    </html>
  );
}
