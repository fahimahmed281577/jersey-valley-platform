"use client";

import { useEffect, useState } from "react";
import { motion } from "framer-motion";
import { cn } from "@/lib/cn";
import { JV_DURATION, JV_EASE } from "@/components/motion/motion-config";

/**
 * Hero pagination dots — motion upgrade of the original static indicator.
 * The active dot expands into a cyan progress pill whose inner fill sweeps
 * continuously. Expansion uses `scaleX` only (GPU-only rule: no width/layout
 * animation) and the pill's layout box is constant, so there is zero layout
 * shift vs the original static markup. Pure decoration (aria-hidden), exactly
 * like the original dots — no slide state is implied or changed.
 * The fill loop is CSS-based and disabled by reduced-motion media queries.
 */
export function HeroSlideDots({ className }: { className?: string }) {
  const [mounted, setMounted] = useState(false);

  // Expand the pill only after hydration so SSR markup stays identical to the
  // original static dots (no hydration mismatch).
  useEffect(() => {
    const timer = window.setTimeout(() => setMounted(true), 350);
    return () => window.clearTimeout(timer);
  }, []);

  return (
    <div
      aria-hidden="true"
      className={cn(
        "relative z-10 flex items-center justify-center gap-2.5 pb-6 pt-2 lg:pt-0",
        className,
      )}
    >
      {[0, 1, 2].map((index) =>
        index === 0 ? (
          <motion.span
            key="active"
            className="relative flex h-2.5 w-[26px] items-center overflow-hidden rounded-full bg-cyan shadow-[0_0_8px_#02EFF0] will-change-transform"
            style={{ originX: 0 }}
            initial={false}
            animate={{ scaleX: mounted ? 1 : 0.38 }}
            transition={{ duration: JV_DURATION.fast, ease: JV_EASE }}
          >
            <span className="jv-hero-pill__fill absolute inset-y-0 left-0 w-full origin-left bg-white/70" />
          </motion.span>
        ) : (
          <span
            key={index}
            className={cn(
              "h-2.5 w-2.5 rounded-full",
              index === 1 ? "bg-white/75" : "bg-white/30",
            )}
          />
        ),
      )}
    </div>
  );
}

export default HeroSlideDots;
