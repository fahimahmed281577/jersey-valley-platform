"use client";

import { useEffect, useState, type ReactNode } from "react";
import { motion, useReducedMotion } from "framer-motion";
import { cn } from "@/lib/cn";
import { JV_DURATION, JV_EASE } from "@/components/motion/motion-config";

/**
 * Horizontal curtain wipe: the wrapped container is revealed left-to-right
 * via `clip-path: inset(0 100% 0 0) -> inset(0 0% 0 0)` the first time it
 * enters the viewport.
 *
 * Stuck-proof & hydration-safe guarantees:
 * - Keeps `initial` identical across SSR and first client render (zero React
 *   hydration mismatch regardless of OS `prefers-reduced-motion`).
 * - Pre-hydration visibility under `prefers-reduced-motion: reduce` is
 *   guaranteed by the CSS `@media (prefers-reduced-motion: reduce)` rule on
 *   `[data-jv-curtain-reveal="true"]` in `globals.css`.
 * - Post-mount, if reduced motion is active, `animate` immediately settles to
 *   `inset(0 0% 0 0)` with `duration: 0`.
 * - Under normal motion, `viewport={{ once: true, amount: "some" }}` triggers
 *   immediately on first pixel entry so tall/wide elements never stay clipped.
 */
export function CurtainReveal({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  const prefersReducedMotion = useReducedMotion();
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  const reduced = mounted && Boolean(prefersReducedMotion);

  return (
    <motion.div
      data-jv-curtain-reveal="true"
      className={cn("will-change-[clip-path]", className)}
      initial={{ clipPath: "inset(0 100% 0 0)" }}
      animate={reduced ? { clipPath: "inset(0 0% 0 0)", opacity: 1 } : undefined}
      whileInView={reduced ? undefined : { clipPath: "inset(0 0% 0 0)" }}
      viewport={{ once: true, amount: "some" }}
      transition={
        reduced
          ? { duration: 0 }
          : { duration: JV_DURATION.slow + 0.1, ease: JV_EASE }
      }
    >
      {children}
    </motion.div>
  );
}

export default CurtainReveal;
