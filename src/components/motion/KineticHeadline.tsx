"use client";

import { motion } from "framer-motion";
import { cn } from "@/lib/cn";
import { JV_EASE } from "@/components/motion/motion-config";

export type KineticHeadlineLine = {
  text: string;
  /** Per-line classes (e.g. "text-cyan" for the accent line). */
  className?: string;
};

/**
 * Kinetic masked headline: each line rises from behind its own
 * `overflow-hidden` mask (y: 105% -> 0%) with a tight 0.1s stagger.
 * GPU-only transform animation. The `<h1>`/`<h2>` tag, id and typography
 * classes are provided by the caller so markup and SEO stay identical.
 */
export function KineticHeadline({
  lines,
  as = "h1",
  id,
  className,
  delay = 0,
  stagger = 0.1,
}: {
  lines: readonly KineticHeadlineLine[];
  as?: "h1" | "h2";
  id?: string;
  /** Typography classes for the heading element itself. */
  className?: string;
  /** Base delay before the first line rises (seconds). */
  delay?: number;
  /** Stagger between lines (seconds). */
  stagger?: number;
}) {
  const Tag = as;
  return (
    <Tag id={id} className={className}>
      {lines.map((line, index) => (
        <span
          key={line.text}
          className="block overflow-hidden"
          style={{ paddingBottom: "0.06em", marginBottom: "-0.06em" }}
        >
          <motion.span
            className={cn("block will-change-transform", line.className)}
            initial={{ y: "105%" }}
            animate={{ y: "0%" }}
            transition={{
              duration: 0.55,
              ease: JV_EASE,
              delay: delay + index * stagger,
            }}
          >
            {line.text}
          </motion.span>
        </span>
      ))}
    </Tag>
  );
}

export default KineticHeadline;
