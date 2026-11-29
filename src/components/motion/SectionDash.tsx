"use client";

import { motion } from "framer-motion";
import { cn } from "@/lib/cn";
import { JV_DURATION, JV_EASE, JV_VIEWPORT } from "@/components/motion/motion-config";

/**
 * The small cyan accent dash above editorial section headings.
 * Draws in horizontally (`scaleX: 0 -> 1`, origin-left) the first time it
 * enters the viewport; stays visible afterwards (viewport `once: true`).
 * GPU-only transform animation; honours MotionConfig reducedMotion.
 */
export function SectionDash({
  className,
  size = "md",
}: {
  className?: string;
  /** "md" = heading accent dash (w-10), "sm" = eyebrow side dash (w-5). */
  size?: "md" | "sm";
}) {
  return (
    <motion.span
      aria-hidden="true"
      className={cn(
        "block origin-left rounded-full bg-cyan",
        size === "md" ? "h-1 w-10" : "h-0.5 w-5",
        className,
      )}
      style={{ originX: 0 }}
      initial={{ scaleX: 0 }}
      whileInView={{ scaleX: 1 }}
      viewport={JV_VIEWPORT}
      transition={{ duration: JV_DURATION.fast + 0.1, ease: JV_EASE }}
    />
  );
}

export default SectionDash;
