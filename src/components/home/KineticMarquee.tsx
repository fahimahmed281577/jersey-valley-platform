import { cn } from "@/lib/cn";

/**
 * Infinite kinetic marquee strip (pure CSS `translate3d` loop).
 * ---------------------------------------------------------------------------
 * - Server Component: zero JS, zero hydration cost, GPU-only transform.
 * - The track holds two identical halves and translates -50% for a seamless
 *   loop; hovering pauses it (`animation-play-state`).
 * - `prefers-reduced-motion` drops the animation and re-flows the items as a
 *   static wrapped row (see `.jv-marquee__track` guards in globals.css).
 */
export type MarqueeItem = string;

export function KineticMarquee({
  items,
  className,
  separator = "•",
}: {
  items: readonly MarqueeItem[];
  className?: string;
  separator?: string;
}) {
  if (items.length === 0) return null;

  const renderSequence = (keyPrefix: string, hidden: boolean) => (
    <span
      className={cn(
        "inline-flex shrink-0 items-center",
        // The duplicate half exists purely to make the CSS loop seamless. It is
        // hidden when the animation is off (prefers-reduced-motion) so the
        // static fallback never shows two identical rows.
        hidden && "jv-marquee__dup",
      )}
      aria-hidden={hidden ? "true" : undefined}
      key={keyPrefix}
    >
      {items.map((item, index) => (
        <span key={`${keyPrefix}-${index}`} className="inline-flex items-center">
          <span className="whitespace-nowrap">{item}</span>
          <span
            aria-hidden="true"
            className="mx-4 text-cyan/70 sm:mx-6"
          >
            {separator}
          </span>
        </span>
      ))}
    </span>
  );

  return (
    <div
      className={cn(
        "jv-marquee border-y border-white/10 bg-ink-deep/80 select-none",
        className,
      )}
      aria-label="Jersey Valley product promises"
    >
      <div className="jv-marquee__track py-2.5 text-[10px] font-extrabold uppercase tracking-[0.22em] text-white/85 sm:text-[11px]">
        {renderSequence("a", false)}
        {renderSequence("b", true)}
      </div>
    </div>
  );
}

export default KineticMarquee;
