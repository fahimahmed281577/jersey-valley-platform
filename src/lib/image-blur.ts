import {
  FALLBACK_BLUR_DARK,
  FALLBACK_BLUR_LIGHT,
  IMAGE_BLUR_MANIFEST,
} from "@/lib/image-blur-manifest";

/**
 * Blurred image placeholder helpers.
 * ---------------------------------------------------------------------------
 * Local `/images/**` assets resolve to a real LQIP preview generated at build
 * time (see `scripts/generate-image-blur-manifest.mjs`). Remote product images
 * (Supabase Storage) fall back to a neutral tinted plate so `next/image` still
 * fades in smoothly instead of flashing a flat block.
 *
 * Usage:
 *   <Image ... {...imageBlurProps(src, "dark")} className="jv-img-reveal ..." />
 *
 * `tone` picks the fallback plate for remote images only:
 *   "light"  → white / bone surfaces (editorial cards, panels)
 *   "dark"   → obsidian plates (jersey stage, dark route banners)
 */
export type ImageBlurProps =
  | { placeholder: "blur"; blurDataURL: string }
  | Record<string, never>;

function normaliseSrc(src: string | null | undefined): string {
  if (typeof src !== "string") return "";
  const trimmed = src.trim();
  if (trimmed.length === 0) return "";
  // Strip query/hash so versioned local assets still match the manifest.
  return trimmed.split("?")[0].split("#")[0];
}

/** Resolves the LQIP preview for a local image path, if one exists. */
export function getBlurDataURL(src: string | null | undefined): string | null {
  const clean = normaliseSrc(src);
  if (clean.length === 0) return null;
  if (!clean.startsWith("/")) return null;
  return IMAGE_BLUR_MANIFEST[clean] ?? null;
}

/** Spreadable `next/image` blur props (empty object when unknown). */
export function imageBlurProps(
  src: string | null | undefined,
  tone: "light" | "dark" = "light",
): ImageBlurProps {
  const local = getBlurDataURL(src);
  if (local) return { placeholder: "blur", blurDataURL: local };
  const clean = normaliseSrc(src);
  if (clean.length === 0) return {};
  // Remote / unknown asset: neutral tinted plate, still an editorial fade-in.
  return {
    placeholder: "blur",
    blurDataURL: tone === "dark" ? FALLBACK_BLUR_DARK : FALLBACK_BLUR_LIGHT,
  };
}

export default imageBlurProps;
