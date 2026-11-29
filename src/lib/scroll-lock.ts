/**
 * Body scroll lock shared by the cart drawer and the search overlay.
 * - Reference-counted so stacked overlays never fight each other.
 * - `overflow: hidden` on <html> (see `html.jv-scroll-locked` in globals.css).
 *   Desktop Lenis keeps running but the window cannot actually scroll while
 *   locked; touch devices are locked natively.
 */
let lockCount = 0;

export function acquireScrollLock(): void {
  if (typeof document === "undefined") return;
  lockCount += 1;
  if (lockCount === 1) {
    document.documentElement.classList.add("jv-scroll-locked");
  }
}

export function releaseScrollLock(): void {
  if (typeof document === "undefined") return;
  lockCount = Math.max(0, lockCount - 1);
  if (lockCount === 0) {
    document.documentElement.classList.remove("jv-scroll-locked");
  }
}
