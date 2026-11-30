/**
 * Jersey Valley — Typed Meta Pixel Analytics Module (GA4-Ready Architecture).
 * ---------------------------------------------------------------------------
 * - Strictly gated behind `NEXT_PUBLIC_META_PIXEL_ID` (numeric Pixel ID).
 * - When unset or SSR, every function is a safe no-op with zero network requests
 *   and zero console errors.
 * - Demo Mode guard: conversion events (`InitiateCheckout`, `Purchase`) NEVER
 *   fire for Demo Mode / `JV-DEMO-*` traffic so ad accounts are never polluted.
 * - `Purchase` includes `eventID: orderRef` for Conversions API deduplication
 *   and guards against duplicate firing via `sessionStorage`.
 */

type FbqFunction = (
  action: "init" | "track" | "trackCustom",
  eventName: string,
  params?: Record<string, unknown>,
  options?: { eventID?: string },
) => void;

declare global {
  interface Window {
    fbq?: FbqFunction;
    _fbq?: FbqFunction;
  }
}

const PIXEL_ID_PATTERN = /^\d{5,25}$/;
const PURCHASE_DEDUP_PREFIX = "jv-pixel-purchase:";
let runtimePixelIdOverride: string | null = null;

export function setRuntimeMetaPixelId(raw: string | null | undefined): void {
  const clean = (raw ?? "").trim();
  runtimePixelIdOverride = PIXEL_ID_PATTERN.test(clean) ? clean : null;
}

/**
 * Pure resolver: a valid CMS Pixel ID wins, otherwise fall back to the build-time
 * `NEXT_PUBLIC_META_PIXEL_ID`. Passing an empty/invalid CMS ID correctly falls
 * through to the env value instead of leaving a stale override in place.
 */
export function resolveMetaPixelId(
  cmsPixelId?: string | null,
): string | null {
  const cms = (cmsPixelId ?? "").trim();
  if (PIXEL_ID_PATTERN.test(cms)) return cms;
  const envId = process.env.NEXT_PUBLIC_META_PIXEL_ID?.trim() ?? "";
  return PIXEL_ID_PATTERN.test(envId) ? envId : null;
}

export function getMetaPixelId(): string | null {
  if (runtimePixelIdOverride) return runtimePixelIdOverride;
  return resolveMetaPixelId(null);
}

export function isMetaPixelConfigured(): boolean {
  return getMetaPixelId() !== null;
}

function safeFbq(
  eventName: string,
  params?: Record<string, unknown>,
  options?: { eventID?: string },
): boolean {
  if (!isMetaPixelConfigured()) return false;
  if (typeof window === "undefined" || typeof window.fbq !== "function") {
    return false;
  }
  try {
    if (options?.eventID) {
      window.fbq("track", eventName, params ?? {}, { eventID: options.eventID });
    } else if (params) {
      window.fbq("track", eventName, params);
    } else {
      window.fbq("track", eventName);
    }
    return true;
  } catch {
    return false;
  }
}

export function trackPageView(): boolean {
  return safeFbq("PageView");
}

export function trackViewContent(input: {
  contentId: string;
  contentName: string;
  contentCategory: string;
  value: number | null;
  isDemoMode?: boolean;
}): boolean {
  if (input.isDemoMode) return false;
  return safeFbq("ViewContent", {
    content_ids: [input.contentId],
    content_name: input.contentName,
    content_category: input.contentCategory,
    content_type: "product",
    currency: "BDT",
    ...(typeof input.value === "number" && Number.isFinite(input.value)
      ? { value: input.value }
      : {}),
  });
}

export function trackAddToCart(input: {
  contentId: string;
  contentName: string;
  value: number | null;
  numItems: number;
  isDemoMode?: boolean;
}): boolean {
  if (input.isDemoMode) return false;
  return safeFbq("AddToCart", {
    content_ids: [input.contentId],
    content_name: input.contentName,
    content_type: "product",
    currency: "BDT",
    num_items: input.numItems,
    ...(typeof input.value === "number" && Number.isFinite(input.value)
      ? { value: input.value }
      : {}),
  });
}

export function trackInitiateCheckout(input: {
  value: number | null;
  numItems: number;
  contentIds: string[];
  isDemoMode?: boolean;
}): boolean {
  if (input.isDemoMode) return false;
  return safeFbq("InitiateCheckout", {
    content_ids: input.contentIds,
    content_type: "product",
    currency: "BDT",
    num_items: input.numItems,
    ...(typeof input.value === "number" && Number.isFinite(input.value)
      ? { value: input.value }
      : {}),
  });
}

export function trackPurchase(input: {
  orderRef: string;
  value: number | null;
  numItems: number;
  contentIds: string[];
  isDemoMode?: boolean;
}): boolean {
  const cleanRef = input.orderRef.trim().toUpperCase();
  if (!cleanRef || input.isDemoMode || cleanRef.startsWith("JV-DEMO-")) {
    return false;
  }

  // Deduplicate Purchase events on page refresh via sessionStorage
  const dedupKey = `${PURCHASE_DEDUP_PREFIX}${cleanRef}`;
  if (typeof window !== "undefined") {
    try {
      if (window.sessionStorage.getItem(dedupKey) === "1") {
        return false;
      }
    } catch {
      // ignore storage errors
    }
  }

  const fired = safeFbq(
    "Purchase",
    {
      content_ids: input.contentIds,
      content_type: "product",
      currency: "BDT",
      num_items: input.numItems,
      ...(typeof input.value === "number" && Number.isFinite(input.value)
        ? { value: input.value }
        : {}),
    },
    { eventID: cleanRef },
  );

  if (fired && typeof window !== "undefined") {
    try {
      window.sessionStorage.setItem(dedupKey, "1");
    } catch {
      // ignore storage errors
    }
  }

  return fired;
}
