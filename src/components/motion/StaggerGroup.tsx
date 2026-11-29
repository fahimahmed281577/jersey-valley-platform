"use client";

import { useEffect, useState, type ReactNode } from "react";
import { motion, useReducedMotion } from "framer-motion";
import {
  fadeUpVariants,
  staggerContainerVariants,
} from "@/components/motion/motion-config";

/**
 * Scroll-triggered stagger container. Children should be `StaggerItem`
 * (or any `motion.*` element using the shared variants).
 *
 * Stuck-proof & hydration-safe guarantees:
 * - Keeps `initial="hidden"` identical on SSR and first client render (zero
 *   hydration mismatch). Pre-hydration visibility under reduced motion is
 *   enforced via `[data-jv-stagger-item="true"]` in `globals.css`.
 * - Post-mount, if reduced motion is active, `animate="visible"` settles all
 *   items immediately.
 * - Uses `viewport={{ once: true, amount: "some" }}` and `stagger <= 0.08s`
 *   so tall mobile stacks and fast scrollers never leave trailing cards hidden.
 */
export function StaggerGroup({
  children,
  className,
  stagger = 0.07,
}: {
  children: ReactNode;
  className?: string;
  /** Seconds between children (clamped <= 0.08s). */
  stagger?: number;
}) {
  const prefersReducedMotion = useReducedMotion();
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  const reduced = mounted && Boolean(prefersReducedMotion);
  const clampedStagger = Math.min(stagger, 0.08);

  return (
    <motion.div
      data-jv-stagger-group="true"
      className={className}
      initial="hidden"
      animate={reduced ? "visible" : undefined}
      whileInView={reduced ? undefined : "visible"}
      viewport={{ once: true, amount: "some" }}
      variants={staggerContainerVariants(reduced ? 0 : clampedStagger)}
    >
      {children}
    </motion.div>
  );
}

/**
 * Child of `StaggerGroup`: fades up (y 28 -> 0) with the shared athletic
 * easing. Renders a plain wrapper so server-rendered children (e.g. Links
 * with rich content) stay untouched inside it.
 */
export function StaggerItem({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <motion.div
      data-jv-stagger-item="true"
      className={className}
      variants={fadeUpVariants}
    >
      {children}
    </motion.div>
  );
}

export default StaggerGroup;
