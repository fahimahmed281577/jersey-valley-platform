"use client";

import { motion, useScroll, useSpring } from "framer-motion";
import { cn } from "@/lib/cn";

/**
 * 2px cyan scroll-progress hairline attached to the bottom edge of the sticky
 * navbar. Driven by Framer Motion `useScroll` + `useSpring` (scaleX with
 * origin-left) so it tracks page progress with a crisp, slightly elastic feel.
 * Pure decoration (`aria-hidden`), GPU transform only.
 */
export function ScrollProgressHairline({ className }: { className?: string }) {
  const { scrollYProgress } = useScroll();
  const scaleX = useSpring(scrollYProgress, {
    stiffness: 260,
    damping: 34,
    restDelta: 0.001,
  });

  return (
    <motion.div
      aria-hidden="true"
      className={cn("h-[1.5px] w-full origin-left bg-cyan will-change-transform", className)}
      style={{ scaleX, originX: 0 }}
    />
  );
}

export default ScrollProgressHairline;
