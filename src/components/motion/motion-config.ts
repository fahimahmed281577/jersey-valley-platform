/**
 * JERSEY VALLEY — shared motion system (Phase: 60fps sports-editorial polish).
 * ---------------------------------------------------------------------------
 * Rules enforced across every animation in the app:
 * 1. Athletic easing: one crisp cubic-bezier, snappy 0.45s–0.7s durations.
 *    No sluggish `ease-in-out` sweeps.
 * 2. GPU-only properties: animations touch `transform`, `opacity`, and
 *    `clip-path` only — never layout properties (top/left/width/height).
 * 3. Scroll reveals use the shared viewport preset (`once: true, amount: 0.18`)
 *    so sections never disappear when scrolling back up.
 * 4. Accessibility: the app is wrapped in `<MotionConfig reducedMotion="user">`
 *    (MotionProvider), and hover-only effects are gated behind
 *    `(hover: hover) and (pointer: fine)` via `useIsFinePointer()`.
 *
 * This module is intentionally side-effect free and safe to import from both
 * Server and Client Components (pure constants only).
 */

/** Athletic cubic-bezier — fast exit, long soft landing. */
export const JV_EASE: [number, number, number, number] = [0.22, 1, 0.36, 1];

/** Snappy durations in seconds (0.45s–0.7s band). */
export const JV_DURATION = {
  /** Micro interactions (badges, dashes, arrows). */
  fast: 0.35,
  /** Standard reveals. */
  base: 0.5,
  /** Larger cinematic entrances (curtain wipes, headline lines). */
  slow: 0.65,
  /** Hero settle zoom — the one deliberately longer cinematic beat. */
  settle: 1.1,
} as const;

/**
 * Shared scroll-reveal viewport: reveal once, slightly before the element is
 * fully visible, and never hide it again when scrolling back up.
 */
export const JV_VIEWPORT = { once: true, amount: 0.18 } as const;

/** Cart badge spring-bounce. */
export const JV_BADGE_SPRING = { type: "spring", stiffness: 520, damping: 22, mass: 0.9 } as const;

/** Standard fade-up entrance variants (used by stagger groups). */
export const fadeUpVariants = {
  hidden: { opacity: 0, y: 28 },
  visible: {
    opacity: 1,
    y: 0,
    transition: { duration: JV_DURATION.base, ease: JV_EASE },
  },
} as const;

/** Tighter fade-up for dense grids (WhySection wave, product tiles). */
export const fadeUpTightVariants = {
  hidden: { opacity: 0, y: 24 },
  visible: {
    opacity: 1,
    y: 0,
    transition: { duration: JV_DURATION.base, ease: JV_EASE },
  },
} as const;

/** Parent container that staggers its `motion.*` children. */
export const staggerContainerVariants = (stagger: number) =>
  ({
    hidden: {},
    visible: { transition: { staggerChildren: stagger } },
  }) as const;
