"use client";

import { useEffect, useRef, useState } from "react";
import { motion, useReducedMotion, useScroll, useTransform } from "framer-motion";
import type { ReactNode } from "react";
import { cn } from "@/lib/cn";

/**
 * Scroll-linked vertical parallax wrapper (GPU transform only).
 * - Tracks the wrapper's OWN position in the viewport, so it works identically
 *   at any page depth: y travels from `+offset` (element below viewport) to
 *   `-offset` (element above viewport), scaled by `direction`.
 * - `direction: -1` gives the editorial opposite-direction drift (retro frame).
 * - Children pass straight through (server-rendered `next/image` is fine).
 * - Hydration-safe: the markup is IDENTICAL on server and client; the movement
 *   arms itself after mount and stays off for `prefers-reduced-motion` users
 *   (whose transform animations are additionally disabled by MotionConfig).
 */
export function Parallax({
  children,
  className,
  offset = 64,
  direction = 1,
  ariaHidden = false,
}: {
  children: ReactNode;
  className?: string;
  /** Max vertical travel in px across the element's full viewport crossing. */
  offset?: number;
  direction?: 1 | -1;
  ariaHidden?: boolean;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const reducedMotion = useReducedMotion() ?? false;
  // Post-mount arming only — never branch the rendered markup on the media
  // query, or server and client render different trees (hydration diff).
  const [armed, setArmed] = useState(false);
  useEffect(() => {
    if (!reducedMotion) setArmed(true);
  }, [reducedMotion]);

  const { scrollYProgress } = useScroll({
    target: ref,
    offset: ["start end", "end start"],
  });
  const y = useTransform(
    scrollYProgress,
    [0, 1],
    [offset * direction, -offset * direction],
  );
  const ariaProps = ariaHidden ? ({ "aria-hidden": true } as const) : {};

  return (
    <motion.div
      ref={ref}
      className={cn("will-change-transform", className)}
      style={{ y: armed ? y : 0 }}
      {...ariaProps}
    >
      {children}
    </motion.div>
  );
}

export default Parallax;
