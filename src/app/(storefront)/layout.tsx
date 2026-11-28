import type { Metadata, Viewport } from "next";
import { Anton, Outfit } from "next/font/google";
import "../globals.css";
import { Header } from "@/components/Header";
import { Footer } from "@/components/Footer";
import { CartProvider } from "@/components/cart/CartProvider";
import { CartDrawer } from "@/components/cart/CartDrawer";
import { IntroLoaderOverlay } from "@/components/intro/IntroLoaderOverlay";
import { SmoothScrollProvider } from "@/components/storefront/SmoothScrollProvider";
import {
  HOME_DESCRIPTION,
  HOME_TITLE,
  resolveStorefrontRobots,
} from "@/lib/seo-metadata";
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

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${outfit.variable} ${anton.variable}`}>
      <head />
      <body className="min-h-0 bg-paper text-ink font-sans antialiased">
        <IntroLoaderOverlay />
        <CartProvider>
          <SmoothScrollProvider>
            <div className="flex min-h-screen flex-col">
              <Header />
              <main className="flex-1">{children}</main>
              <Footer />
            </div>
            <CartDrawer />
          </SmoothScrollProvider>
        </CartProvider>
      </body>
    </html>
  );
}
