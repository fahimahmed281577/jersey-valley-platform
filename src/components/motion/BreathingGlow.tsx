"use client";

import { useEffect, useState } from "react";
import { motion, useReducedMotion } from "framer-motion";
import type { ReactNode } from "react";
import { cn } from "@/lib/cn";

/**
 * Faint breathing opacity pulse for ambient cyan stadium-lighting accents.
 * Cycles gently between `minOpacity` and 1 (~4.6s period). GPU opacity only.
 * Hydration-safe: identical markup on server and client; the loop arms itself
 * after mount and stays static for `prefers-reduced-motion` users.
 */
export function BreathingGlow({
  children,
  className,
  period = 4.6,
  minOpacity = 0.75,
  delay = 0,
}: {
  children: ReactNode;
  className?: string;
  /** Full cycle duration in seconds. */
  period?: number;
  /** Lowest opacity reached during the breath. */
  minOpacity?: number;
  delay?: number;
}) {
  const reducedMotion = useReducedMotion() ?? false;
  // Post-mount arming only — never branch the markup on the media query.
  const [armed, setArmed] = useState(false);
  useEffect(() => {
    if (!reducedMotion) setArmed(true);
  }, [reducedMotion]);

  return (
    <motion.div
      className={cn("will-change-[opacity]", className)}
      initial={{ opacity: 1 }}
      animate={armed ? { opacity: [1, minOpacity, 1] } : { opacity: 1 }}
      transition={
        armed
          ? { duration: period, times: [0, 0.5, 1], delay, repeat: Infinity, ease: "easeInOut" }
          : { duration: 0 }
      }
    >
      {children}
    </motion.div>
  );
}

export default BreathingGlow;
