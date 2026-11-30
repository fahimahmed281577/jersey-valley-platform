"use client";

import { useEffect, useRef, useState } from "react";
import { motion, useReducedMotion, useScroll, useTransform } from "framer-motion";

/**
 * Giant editorial background watermark ("RETRO • CLASSICS") that drifts
 * horizontally against the scroll.
 * ---------------------------------------------------------------------------
 * - Desktop only (`hidden lg:block`) — mobile never pays the scroll listener.
 * - Transform-only (GPU), armed after mount so SSR markup is identical, and
 *   completely static for `prefers-reduced-motion` users.
 * - Pure decoration: `aria-hidden` + `pointer-events-none`, so it never
 *   interferes with the CMS-bound image or copy above it.
 */
export function RetroWatermark({
  text = "RETRO • CLASSICS",
  className,
}: {
  text?: string;
  className?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const reducedMotion = useReducedMotion() ?? false;
  const [armed, setArmed] = useState(false);

  useEffect(() => {
    if (!reducedMotion) setArmed(true);
  }, [reducedMotion]);

  const { scrollYProgress } = useScroll({
    target: ref,
    offset: ["start end", "end start"],
  });
  const x = useTransform(scrollYProgress, [0, 1], ["4%", "-10%"]);

  return (
    <div
      ref={ref}
      aria-hidden="true"
      className={`pointer-events-none absolute inset-0 hidden items-center overflow-hidden lg:flex ${className ?? ""}`}
    >
      <motion.span
        className="select-none whitespace-nowrap font-display font-black uppercase leading-none tracking-[-0.03em] text-white/[0.055] will-change-transform"
        style={{
          x: armed ? x : 0,
          fontSize: "clamp(9rem, 17vw, 20rem)",
        }}
      >
        {text}
      </motion.span>
    </div>
  );
}

export default RetroWatermark;
