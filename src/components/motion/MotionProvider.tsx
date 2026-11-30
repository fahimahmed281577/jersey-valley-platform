"use client";

import { LazyMotion, domAnimation, MotionConfig } from "framer-motion";
import type { ReactNode } from "react";
import { JV_DURATION, JV_EASE } from "@/components/motion/motion-config";

/**
 * Global framer-motion configuration for the storefront.
 * - `LazyMotion` with `domAnimation` tree-shakes unused animation features
 *   (layout, reorder, sharedElement, swap) from the client bundle, slimming
 *   the framer-motion payload for storefront pages that only need opacity,
 *   transform, and spring-based enter/exit transitions.
 * - `reducedMotion="user"` honours the OS-level `prefers-reduced-motion`
 *   setting: framer-motion skips transform/opacity animation entirely for
 *   users who opt out, while content stays fully visible.
 * - The default transition is the shared athletic easing so any `motion.*`
 *   element without an explicit transition still lands on the house style.
 */
export function MotionProvider({ children }: { children: ReactNode }) {
  return (
    <LazyMotion features={domAnimation}>
      <MotionConfig
        reducedMotion="user"
        transition={{ duration: JV_DURATION.base, ease: JV_EASE }}
      >
        {children}
      </MotionConfig>
    </LazyMotion>
  );
}

export default MotionProvider;
