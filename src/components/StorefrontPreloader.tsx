"use client";

import { useEffect, useRef, useState } from "react";
import { motion } from "framer-motion";
import { JV_DURATION, JV_EASE } from "@/components/motion/motion-config";

const PRELOADER_SESSION_KEY = "jv_intro_seen";
const PRELOADER_DURATION_MS = 950;
const PRELOADER_MAX_WAIT_MS = 6000;

type Phase = "visible" | "exiting" | "done";

/**
 * Storefront flagship preloader — luxury obsidian & electric-cyan football-drop.
 * ---------------------------------------------------------------------------
 * Rendered only by the storefront root layout → never on /admin/*.
 * Once-per-browser-session via sessionStorage "jv_intro_seen".
 * Skipped entirely under prefers-reduced-motion: reduce.
 * GPU-only transforms (scaleX + translateY) for 60 FPS; zero layout shift;
 * pointer-events-none immediately on exit; no hydration warnings.
 */
export function StorefrontPreloader() {
  const [phase, setPhase] = useState<Phase>("visible");
  const overlayRef = useRef<HTMLDivElement>(null);
  const progressRef = useRef<HTMLSpanElement>(null);
  const counterRef = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    // Once-per-session gate.
    if (typeof sessionStorage !== "undefined" && sessionStorage.getItem(PRELOADER_SESSION_KEY) === "1") {
      setPhase("done");
      return;
    }

    // Reduced motion: skip the preloader instantly.
    if (typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      try { sessionStorage.setItem(PRELOADER_SESSION_KEY, "1"); } catch {}
      setPhase("done");
      return;
    }

    let settled = false;
    let maxTimer: number | undefined;
    let raf: ReturnType<typeof requestAnimationFrame> | undefined;

    const startExit = () => {
      if (settled) return;
      settled = true;
      window.clearTimeout(maxTimer);
      if (raf) cancelAnimationFrame(raf);
      try { sessionStorage.setItem(PRELOADER_SESSION_KEY, "1"); } catch {}
      setPhase("exiting");
    };

    maxTimer = window.setTimeout(startExit, PRELOADER_MAX_WAIT_MS);

    // Drive the cyan progress hairline + 00–100 counter over ~950ms.
    const start = performance.now();
    const tick = (now: number) => {
      const elapsed = now - start;
      const pct = Math.min(100, Math.round((elapsed / PRELOADER_DURATION_MS) * 100));
      if (progressRef.current) progressRef.current.style.transform = `scaleX(${pct / 100})`;
      if (counterRef.current) counterRef.current.textContent = pct.toString().padStart(2, "0");
      if (elapsed < PRELOADER_DURATION_MS) {
        raf = requestAnimationFrame(tick);
      } else {
        window.setTimeout(startExit, 120);
      }
    };
    raf = requestAnimationFrame(tick);

    // Hard exit when page + fonts are ready, bounded by max wait.
    const pageLoaded = new Promise<void>((resolve) => {
      if (document.readyState === "complete") resolve();
      else window.addEventListener("load", () => resolve(), { once: true });
    });
    const fontsReady = typeof document !== "undefined" && "fonts" in document
      ? document.fonts.ready.catch(() => undefined)
      : Promise.resolve();

    Promise.all([pageLoaded, fontsReady]).then(() => {
      window.setTimeout(startExit, Math.max(0, PRELOADER_DURATION_MS - (performance.now() - start)));
    }, startExit);

    return () => {
      settled = true;
      window.clearTimeout(maxTimer);
      if (raf) cancelAnimationFrame(raf);
    };
  }, []);

  // Unmount after the exit transition completes.
  useEffect(() => {
    if (phase !== "exiting") return;
    const finish = () => setPhase("done");
    const fallback = window.setTimeout(finish, 500);
    return () => window.clearTimeout(fallback);
  }, [phase]);

  if (phase === "done") return null;

  const isExiting = phase === "exiting";

  return (
    <motion.div
      ref={overlayRef}
      initial={false}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0, pointerEvents: "none" }}
      transition={{ duration: JV_DURATION.base, ease: JV_EASE }}
      className={`
        fixed inset-0 z-1000 flex flex-col items-center justify-center
        bg-[#070B0E] text-white pointer-events-auto
      `}
      data-phase={phase}
      aria-hidden={isExiting}
    >
      <p role="status" className="sr-only">Loading Jersey Valley</p>

      <motion.div
        initial={{ opacity: 0, scale: 0.92 }}
        animate={{ opacity: 1, scale: 1 }}
        exit={{ opacity: 0, y: "-120%" }}
        transition={{ duration: JV_DURATION.base, ease: JV_EASE }}
        className="relative flex flex-col items-center"
      >
        {/* Cyan radial ambient glow */}
        <div className="absolute -z-10 w-[720px] h-[720px] rounded-full bg-[#06B6D4]/18 blur-[140px] pointer-events-none" />

        {/* JV monogram emblem */}
        <div className="relative mb-8">
          <svg width="104" height="104" viewBox="0 0 104 104" fill="none" className="text-white drop-shadow-[0_0_24px_rgba(6,182,212,0.45)]">
            <defs>
              <linearGradient id="jv-cyan" x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" stopColor="#FFFFFF" />
                <stop offset="100%" stopColor="#06B6D4" />
              </linearGradient>
            </defs>
            {/* Outer shield frame */}
            <path
              d="M30 30 L30 74 L52 94 L74 74 L74 30 Z"
              stroke="white"
              strokeWidth="2.5"
              strokeLinecap="round"
              strokeLinejoin="round"
              fill="none"
              opacity="0.9"
            />
            {/* Inner cyan accent bar */}
            <path
              d="M36 36 L36 68 L68 68 L68 36"
              stroke="#06B6D4"
              strokeWidth="1.5"
              strokeLinecap="round"
              fill="none"
              opacity="0.6"
            />
            {/* JV monogram */}
            <text
              x="52"
              y="58"
              fontFamily="var(--font-display-base), 'Arial Narrow', sans-serif"
              fontSize="32"
              fontWeight="800"
              textAnchor="middle"
              fill="url(#jv-cyan)"
              letterSpacing="-0.06em"
            >
              JV
            </text>
          </svg>
        </div>

        {/* Wordmark */}
        <h1
          className="font-display text-[clamp(2rem,9vw,4rem)] uppercase tracking-[0.16em] font-bold text-white mb-6 leading-none"
        >
          JERSEY VALLEY
        </h1>

        {/* Progress hairline + counter */}
        <div className="w-full max-w-[320px] h-[2px] bg-[#101920] mb-4 overflow-hidden relative">
          <span
            ref={progressRef}
            className="absolute inset-y-0 left-0 h-full bg-[#06B6D4] origin-left scale-x-0 will-change-transform"
            style={{ transformOrigin: "left center" }}
          />
        </div>
        <div className="flex items-baseline gap-1.5 text-[clamp(1rem,3vw,1.75rem)] font-mono tabular-nums font-bold">
          <span ref={counterRef} className="text-[#06B6D4]">00</span>
          <span className="text-white/35">—</span>
          <span className="text-white/35">100</span>
        </div>
      </motion.div>
    </motion.div>
  );
}

export default StorefrontPreloader;
