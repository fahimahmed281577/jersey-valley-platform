/**
 * Storefront intro timing (JS side). The visual timeline lives in globals.css
 * (".jv-intro" section) — compressed in Phase 2 so mobile ad traffic reaches
 * the hero fast while keeping the identical branded aesthetic:
 *   plate settle        0 – 300ms
 *   JERSEY VALLEY rise  100 – 860ms   (words staggered)
 *   cyan underline      520 – 970ms
 *   loading indicator   from 660ms, continuous
 *   exit fade           500ms
 */

/** Reveal end (ms) — the loader never starts its exit before this point. */
export const INTRO_REVEAL_END_MS = 1050;

/** Hard cap (from navigation start): the site is revealed even if `load` never fires. */
export const INTRO_MAX_WAIT_MS = 6000;

/** Exit fade is 500ms in CSS; this is the safety net if `transitionend` never fires. */
export const INTRO_EXIT_FALLBACK_MS = 800;
