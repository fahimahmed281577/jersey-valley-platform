"use client";

import { MotionConfig } from "framer-motion";
import type { ReactNode } from "react";
import { JV_DURATION, JV_EASE } from "@/components/motion/motion-config";

/**
 * Global framer-motion configuration for the storefront.
 * - `reducedMotion="user"` honours the OS-level `prefers-reduced-motion`
 *   setting: framer-motion skips transform/opacity animation entirely for
 *   users who opt out, while content stays fully visible.
 * - The default transition is the shared athletic easing so any `motion.*`
 *   element without an explicit transition still lands on the house style.
 */
export function MotionProvider({ children }: { children: ReactNode }) {
  return (
    <MotionConfig
      reducedMotion="user"
      transition={{ duration: JV_DURATION.base, ease: JV_EASE }}
    >
      {children}
    </MotionConfig>
  );
}

export default MotionProvider;
