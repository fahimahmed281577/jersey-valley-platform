/**
 * Storefront intro timing (JS side). The visual timeline lives in globals.css
 * (".jv-intro" section):
 *   plate settle        0 – 500ms
 *   JERSEY VALLEY rise  200 – 1700ms   (1.5s brand reveal, words staggered)
 *   cyan underline      1100 – 2100ms  (1s)
 *   loading indicator   from 1700ms, continuous
 *   exit fade           500ms
 */

/** Reveal end (ms) — the loader never starts its exit before this point. */
export const INTRO_REVEAL_END_MS = 2100;

/** Hard cap (from navigation start): the site is revealed even if `load` never fires. */
export const INTRO_MAX_WAIT_MS = 6000;

/** Exit fade is 500ms in CSS; this is the safety net if `transitionend` never fires. */
export const INTRO_EXIT_FALLBACK_MS = 800;
