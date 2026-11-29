"use client";

import { useEffect, useState, type ReactNode } from "react";
import { motion, useReducedMotion } from "framer-motion";
import { cn } from "@/lib/cn";
import { JV_DURATION, JV_EASE } from "@/components/motion/motion-config";

/**
 * Single-element scroll reveal: fades up (opacity 0 -> 1, y 24 -> 0) the first
 * time it enters the viewport (`once: true, amount: "some"`). Hydration-safe
 * across both `prefers-reduced-motion: reduce` and `no-preference`.
 */
export function FadeUp({
  children,
  className,
  delay = 0,
  y = 24,
}: {
  children: ReactNode;
  className?: string;
  /** Seconds of extra delay for tight manual staggers. */
  delay?: number;
  /** Override the vertical travel distance (px). */
  y?: number;
}) {
  const prefersReducedMotion = useReducedMotion();
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  const reduced = mounted && Boolean(prefersReducedMotion);

  return (
    <motion.div
      data-jv-fade-up="true"
      className={cn("will-change-transform", className)}
      initial={{ opacity: 0, y }}
      animate={reduced ? { opacity: 1, y: 0 } : undefined}
      whileInView={reduced ? undefined : { opacity: 1, y: 0 }}
      viewport={{ once: true, amount: "some" }}
      transition={
        reduced
          ? { duration: 0 }
          : { duration: JV_DURATION.base, ease: JV_EASE, delay }
      }
    >
      {children}
    </motion.div>
  );
}

export default FadeUp;
