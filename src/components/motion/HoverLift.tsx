"use client";

import { motion } from "framer-motion";
import type { ReactNode } from "react";
import { cn } from "@/lib/cn";
import { JV_DURATION, JV_EASE } from "@/components/motion/motion-config";
import { useIsFinePointer } from "@/components/motion/useIsFinePointer";

/**
 * Hover lift micro-interaction (desktop pointers only).
 * Lifts the wrapped element by `lift` px on hover with the shared athletic
 * easing and returns it crisply on leave.
 * - Touch devices: `useIsFinePointer` starts false on both server and client
 *   (hydration-safe) and arms after mount, so touch renders a plain wrapper.
 * - Reduced motion: MotionConfig (reducedMotion="user") disables the hover
 *   transform globally — the markup stays identical either way.
 */
export function HoverLift({
  children,
  className,
  lift = 6,
}: {
  children: ReactNode;
  className?: string;
  /** Positive px value; the element moves UP by this amount. */
  lift?: number;
}) {
  const isFinePointer = useIsFinePointer();

  if (!isFinePointer) {
    return <div className={className}>{children}</div>;
  }

  return (
    <motion.div
      className={cn("will-change-transform", className)}
      whileHover={{ y: -lift }}
      transition={{ duration: JV_DURATION.fast, ease: JV_EASE }}
    >
      {children}
    </motion.div>
  );
}

export default HoverLift;
