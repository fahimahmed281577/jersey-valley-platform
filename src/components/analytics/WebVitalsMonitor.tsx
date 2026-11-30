"use client";

import { useEffect, useRef } from "react";
import { startWebVitalsMonitoring } from "@/lib/vitals";

/**
 * WebVitalsMonitor — mounts once on the storefront root layout and starts
 * measuring Core Web Vitals (LCP, CLS, INP, FCP, TTFB) for real users.
 *
 * Each metric is beaconed to `/api/vitals` via `navigator.sendBeacon` (with
 * fetch fallback). The component is intentionally minimal: it measures on
 * mount, cleans up observers on unmount, and never throws — RUM must never
 * degrade the visitor experience.
 *
 * Rendered only by the storefront root layout → never on /admin/*.
 */
export function WebVitalsMonitor() {
  const cleanupRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    if (typeof window === "undefined") return;

    const { stop } = startWebVitalsMonitoring("/api/vitals");
    cleanupRef.current = stop;

    return () => {
      cleanupRef.current?.();
      cleanupRef.current = null;
    };
  }, []);

  return null;
}

export default WebVitalsMonitor;
