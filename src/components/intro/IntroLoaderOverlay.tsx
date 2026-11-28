"use client";

import { useEffect, useRef, useState } from "react";
import {
  INTRO_EXIT_FALLBACK_MS,
  INTRO_MAX_WAIT_MS,
  INTRO_REVEAL_END_MS,
} from "@/components/intro/intro-config";

type Phase = "visible" | "exiting" | "done";

/**
 * Full-viewport branded intro for the storefront.
 * ---------------------------------------------------------------------------
 * - Rendered only by the storefront root layout → never on /admin/* (Admin has
 *   its own independent root layout).
 * - Server-rendered in its "visible" state, so it paints with the first HTML
 *   on EVERY full document load (refresh, new tab, direct URL). No storage
 *   flags are used. Client-side navigation keeps the root layout mounted, so
 *   once dismissed it does not replay until the next full load.
 * - `position: fixed` → no layout shift; it does not block hydration (the
 *   storefront hydrates underneath it). Hydration reuses the server DOM, so the
 *   CSS reveal already in progress is never restarted.
 *
 * Exit = (window `load` + fonts ready) AND (brand reveal finished),
 * bounded by INTRO_MAX_WAIT_MS. A CSS fail-safe also hides it if JS never runs.
 */
export function IntroLoaderOverlay() {
  const [phase, setPhase] = useState<Phase>("visible");
  const overlayRef = useRef<HTMLDivElement>(null);

  // Coordinate readiness + reveal completion + max timeout.
  useEffect(() => {
    let settled = false;
    let maxTimer: number | undefined;
    let floorTimer: number | undefined;
    let removeLoadListener: (() => void) | undefined;

    const startExit = () => {
      if (settled) return;
      settled = true;
      window.clearTimeout(maxTimer);
      window.clearTimeout(floorTimer);
      removeLoadListener?.();
      setPhase("exiting");
    };

    // Never trap visitors: performance.now() is measured from navigation start.
    maxTimer = window.setTimeout(startExit, Math.max(0, INTRO_MAX_WAIT_MS - performance.now()));

    const pageLoaded = new Promise<void>((resolve) => {
      if (document.readyState === "complete") {
        resolve();
        return;
      }
      const handler = () => resolve();
      window.addEventListener("load", handler, { once: true });
      removeLoadListener = () => window.removeEventListener("load", handler);
    });

    const fontsReady: Promise<unknown> =
      "fonts" in document ? document.fonts.ready.catch(() => undefined) : Promise.resolve();

    // Never exit before the brand reveal has finished. Two guards, both must
    // pass: (a) the real CSS reveal animations (wordmark + underline) have
    // ended — the infinite indicator is excluded; (b) a time floor of
    // INTRO_REVEAL_END_MS since navigation start, which still holds if the
    // animations cannot be observed. Reduced motion has no reveal → no floor.
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const revealDone = reducedMotion
      ? Promise.resolve()
      : Promise.all([
          new Promise<void>((resolve) => {
            floorTimer = window.setTimeout(resolve, Math.max(0, INTRO_REVEAL_END_MS - performance.now()));
          }),
          (() => {
            const node = overlayRef.current;
            if (!node || typeof node.getAnimations !== "function") return Promise.resolve();
            const reveal = node.getAnimations({ subtree: true }).filter((a) => {
              const end = Number(a.effect?.getComputedTiming().endTime);
              return Number.isFinite(end) && end <= INTRO_REVEAL_END_MS;
            });
            return Promise.all(reveal.map((a) => a.finished.catch(() => undefined)));
          })(),
        ]);

    Promise.all([pageLoaded, fontsReady, revealDone]).then(startExit, startExit);

    return () => {
      settled = true;
      window.clearTimeout(maxTimer);
      window.clearTimeout(floorTimer);
      removeLoadListener?.();
    };
  }, []);

  // Unmount after the exit transition (with a timer fallback).
  useEffect(() => {
    if (phase !== "exiting") return;
    const node = overlayRef.current;
    const finish = () => setPhase("done");
    const onEnd = (event: TransitionEvent) => {
      if (event.target === node && event.propertyName === "opacity") finish();
    };
    node?.addEventListener("transitionend", onEnd);
    const fallback = window.setTimeout(finish, INTRO_EXIT_FALLBACK_MS);
    return () => {
      node?.removeEventListener("transitionend", onEnd);
      window.clearTimeout(fallback);
    };
  }, [phase]);

  if (phase === "done") return null;

  return (
    <div
      ref={overlayRef}
      className="jv-intro"
      data-phase={phase}
      aria-hidden={phase === "exiting" ? true : undefined}
    >
      {/* Single, static announcement — decorative motion is hidden from AT. */}
      <p role="status" className="sr-only">
        Loading Jersey Valley
      </p>

      <div className="jv-intro__inner" aria-hidden="true">
        <p className="jv-intro__wordmark font-display">
          <span className="jv-intro__mask">
            <span className="jv-intro__word">JERSEY</span>
          </span>{" "}
          <span className="jv-intro__mask">
            <span className="jv-intro__word jv-intro__word--late">VALLEY</span>
          </span>
        </p>
        <span className="jv-intro__rule" />
        <span className="jv-intro__track">
          <span className="jv-intro__bar" />
        </span>
        <span className="jv-intro__caption font-sans">Loading</span>
      </div>
    </div>
  );
}
