"use client";

import { useEffect, useState } from "react";
import { motion, useReducedMotion } from "framer-motion";
import type { ReactNode } from "react";
import { cn } from "@/lib/cn";
import { JV_DURATION, JV_EASE } from "@/components/motion/motion-config";

/**
 * Cinematic settle zoom: children start at `scale: 1.06` and ease to `scale: 1`
 * shortly after mount — the editorial "slow zoom in" beat used on hero imagery.
 * Runs once, GPU transform only.
 * Hydration-safe: identical markup on server and client; reduced-motion users
 * get an instant jump to `scale: 1` because MotionConfig (reducedMotion="user")
 * disables transform animations globally.
 */
export function ImageSettle({
  children,
  className,
  delay = 0.15,
}: {
  children: ReactNode;
  className?: string;
  delay?: number;
}) {
  return (
    <motion.div
      className={cn("h-full w-full will-change-transform", className)}
      initial={{ scale: 1.06 }}
      animate={{ scale: 1 }}
      transition={{ duration: JV_DURATION.settle, ease: JV_EASE, delay }}
    >
      {children}
    </motion.div>
  );
}

export default ImageSettle;
