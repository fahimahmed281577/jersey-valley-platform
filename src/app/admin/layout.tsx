import type { Metadata, Viewport } from "next";
import { Anton, Outfit } from "next/font/google";
import "../globals.css";
import { BRAND } from "@/lib/brand";

/**
 * Independent Admin Root Layout (/admin/*).
 * ---------------------------------------------------------------------------
 * Completely isolated from the customer storefront:
 * - No storefront Header
 * - No CartProvider or CartDrawer
 * - No customer navigation or conceptual storefront state
 * - Strict noindex / nofollow metadata
 */
const anton = Anton({
  subsets: ["latin"],
  weight: "400",
  variable: "--font-display-base",
  display: "swap",
});

const outfit = Outfit({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-sans-base",
  display: "swap",
});

export const metadata: Metadata = {
  title: {
    default: `${BRAND.name} | Admin Operations`,
    template: "%s | Jersey Valley Admin",
  },
  description: "Private operator panel for Jersey Valley.",
  robots: {
    index: false,
    follow: false,
    nocache: true,
    googleBot: {
      index: false,
      follow: false,
      noimageindex: true,
    },
  },
};

export const viewport: Viewport = {
  colorScheme: "light",
  themeColor: "#0F282F",
};

export default function AdminRootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en" className={`${outfit.variable} ${anton.variable}`}>
      <head />
      <body className="min-h-screen bg-bone text-ink font-sans antialiased overflow-x-hidden">
        {children}
      </body>
    </html>
  );
}
