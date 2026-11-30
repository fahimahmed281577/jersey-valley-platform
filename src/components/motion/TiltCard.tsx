"use client";

import { useEffect } from "react";
import { motion, useMotionValue, useReducedMotion, useSpring } from "framer-motion";
import type { ReactNode } from "react";
import { cn } from "@/lib/cn";
import { useIsFinePointer } from "@/components/motion/useIsFinePointer";
import { JV_FLAGSHIP_SPRING } from "@/lib/motion";

/**
 * Desktop-only, mouse-reactive 3D tilt (±`maxTilt` degrees, clamped).
 * ---------------------------------------------------------------------------
 * - Pure `rotateX`/`rotateY` transforms driven by spring motion values — GPU
 *   only, no layout reads during animation.
 * - Pointers are tracked at the WINDOW level, so the wrapper never needs
 *   `pointer-events: auto` and can stay inside `aria-hidden`,
 *   `pointer-events-none` decorative layers without blocking clicks.
 * - Disabled entirely on touch devices (`useIsFinePointer`) and for
 *   `prefers-reduced-motion` users, where the child renders untransformed.
 */
export function TiltCard({
  children,
  className,
  maxTilt = 5,
  perspective = 1400,
}: {
  children: ReactNode;
  className?: string;
  /** Maximum rotation in degrees on each axis. */
  maxTilt?: number;
  /** CSS perspective distance in px (larger = subtler depth). */
  perspective?: number;
}) {
  const isFinePointer = useIsFinePointer();
  const reducedMotion = useReducedMotion() ?? false;
  const enabled = isFinePointer && !reducedMotion;

  const rotateX = useMotionValue(0);
  const rotateY = useMotionValue(0);
  const springX = useSpring(rotateX, JV_FLAGSHIP_SPRING);
  const springY = useSpring(rotateY, JV_FLAGSHIP_SPRING);

  useEffect(() => {
    if (!enabled) {
      rotateX.set(0);
      rotateY.set(0);
      return;
    }

    const clamp = (value: number) => Math.max(-1, Math.min(1, value));

    const handleMove = (event: MouseEvent) => {
      // Normalise pointer position to -1..1 around the viewport centre.
      const nx = clamp((event.clientX / window.innerWidth - 0.5) * 2);
      const ny = clamp((event.clientY / window.innerHeight - 0.5) * 2);
      // rotateY follows horizontal travel, rotateX the inverse of vertical.
      rotateY.set(nx * maxTilt);
      rotateX.set(-ny * maxTilt);
    };

    const handleLeave = () => {
      rotateX.set(0);
      rotateY.set(0);
    };

    window.addEventListener("mousemove", handleMove, { passive: true });
    window.addEventListener("mouseout", handleLeave);
    window.addEventListener("blur", handleLeave);
    return () => {
      window.removeEventListener("mousemove", handleMove);
      window.removeEventListener("mouseout", handleLeave);
      window.removeEventListener("blur", handleLeave);
    };
  }, [enabled, maxTilt, rotateX, rotateY]);

  return (
    <div
      className={cn("h-full w-full", className)}
      style={{ perspective: `${perspective}px` }}
    >
      <motion.div
        className="h-full w-full will-change-transform [transform-style:preserve-3d]"
        style={enabled ? { rotateX: springX, rotateY: springY } : undefined}
      >
        {children}
      </motion.div>
    </div>
  );
}

export default TiltCard;
