"use client";

import { useEffect, useRef, type ReactNode } from "react";
import Lenis from "lenis";

export const SMOOTH_SCROLL_OPTIONS = {
  duration: 1.2,
  easing: (t: number) => Math.min(1, 1.001 - Math.pow(2, -10 * t)),
  smoothWheel: true,
} as const;

export function isSmoothScrollEligible(params: {
  isCoarsePointer: boolean;
  prefersReducedMotion: boolean;
}): boolean {
  return !params.isCoarsePointer && !params.prefersReducedMotion;
}

/**
 * Storefront-only Lenis smooth scrolling provider.
 * ---------------------------------------------------------------------------
 * - Client-only: never accesses browser APIs during SSR.
 * - Exactly one active Lenis instance and one RAF loop per mounted provider.
 * - Initializes only on eligible desktop pointer devices (not `pointer: coarse`
 *   and not `prefers-reduced-motion: reduce`).
 * - Reacts dynamically to media-query changes while mounted: destroys Lenis
 *   and cancels RAF when ineligible, and initializes a fresh single instance
 *   if eligibility returns.
 * - Safe under React Strict Mode and cleans up completely on unmount.
 */
export function SmoothScrollProvider({ children }: { children: ReactNode }) {
  const lenisRef = useRef<Lenis | null>(null);
  const rafIdRef = useRef<number | null>(null);

  useEffect(() => {
    if (
      typeof window === "undefined" ||
      typeof window.matchMedia !== "function"
    ) {
      return;
    }

    const coarseQuery = window.matchMedia("(pointer: coarse)");
    const reducedQuery = window.matchMedia("(prefers-reduced-motion: reduce)");

    const stop = () => {
      if (rafIdRef.current !== null) {
        window.cancelAnimationFrame(rafIdRef.current);
        rafIdRef.current = null;
      }
      if (lenisRef.current !== null) {
        lenisRef.current.destroy();
        lenisRef.current = null;
      }
    };

    const start = () => {
      // Prevent duplicate Lenis instances or duplicate RAF loops.
      if (lenisRef.current !== null) return;

      const lenis = new Lenis({
        duration: SMOOTH_SCROLL_OPTIONS.duration,
        easing: SMOOTH_SCROLL_OPTIONS.easing,
        smoothWheel: SMOOTH_SCROLL_OPTIONS.smoothWheel,
      });
      lenisRef.current = lenis;

      let rafId = 0;
      function raf(time: number) {
        if (lenisRef.current !== lenis) return;
        lenis.raf(time);
        rafId = window.requestAnimationFrame(raf);
        rafIdRef.current = rafId;
      }

      rafId = window.requestAnimationFrame(raf);
      rafIdRef.current = rafId;
    };

    const syncEligibility = () => {
      const eligible = isSmoothScrollEligible({
        isCoarsePointer: coarseQuery.matches,
        prefersReducedMotion: reducedQuery.matches,
      });
      if (eligible) {
        start();
      } else {
        stop();
      }
    };

    syncEligibility();

    coarseQuery.addEventListener("change", syncEligibility);
    reducedQuery.addEventListener("change", syncEligibility);

    return () => {
      coarseQuery.removeEventListener("change", syncEligibility);
      reducedQuery.removeEventListener("change", syncEligibility);
      stop();
    };
  }, []);

  return <>{children}</>;
}

export default SmoothScrollProvider;
