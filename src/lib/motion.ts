/**
 * JERSEY VALLEY — Flagship motion tokens (Design & 60/120 FPS polish pack).
 * ---------------------------------------------------------------------------
 * This is the lightweight, side-effect-free motion vocabulary shared by the
 * flagship storefront surfaces (Header, Hero, Product Cards, /shop, PDP,
 * RetroSpotlight, Cart Drawer). Pure constants only — safe to import from both
 * Server and Client Components.
 *
 * Guardrails enforced app-wide:
 * 1. GPU-only animation: only `transform` and `opacity` are animated on scroll
 *    or in loops. Layout properties (`width`, `height`, `top`, `left`) and
 *    `box-shadow` are NEVER animated directly on scroll.
 * 2. `prefers-reduced-motion` is honoured globally via
 *    `<MotionConfig reducedMotion="user">` (see MotionProvider) plus CSS
 *    `@media (prefers-reduced-motion: reduce)` guards for the marquee / shimmer
 *    / grain loops in globals.css.
 * 3. Hover-only effects are gated behind `(hover: hover) and (pointer: fine)`
 *    (see `useIsFinePointer`).
 */

/** Flagship expo ease — fast launch, long soft landing. */
export const JV_FLAGSHIP_EASE: [number, number, number, number] = [0.16, 1, 0.3, 1];

/** Snappy flagship spring — crisp, no wobble. */
export const JV_FLAGSHIP_SPRING = {
  type: "spring",
  stiffness: 420,
  damping: 32,
} as const;

/** Shared-layout pill spring (slightly softer for gliding highlights). */
export const JV_PILL_SPRING = {
  type: "spring",
  stiffness: 480,
  damping: 34,
} as const;

/** Cart / add-to-bag badge pop keyframes (scale overshoot). */
export const JV_POP_KEYFRAMES = { scale: [1, 1.32, 1] } as const;

/** GPU-only transition helper for transform/opacity reveals. */
export const JV_REVEAL = {
  duration: 0.5,
  ease: JV_FLAGSHIP_EASE,
} as const;

/** Staggered grid reveal viewport (reveal once, slightly before in view). */
export const JV_GRID_VIEWPORT = { once: true, amount: 0.15 } as const;

/** Strict list of properties that may be animated (documentation + guardrail). */
export const JV_GPU_ONLY_PROPERTIES = ["transform", "opacity"] as const;