import type { ReactNode } from "react";
import { cn } from "@/lib/cn";
import { SectionDash } from "@/components/motion/SectionDash";

export type SectionHeadingProps = {
  /** Optional two-digit section number from the approved homepage order. */
  index?: string;
  eyebrow?: string;
  title: ReactNode;
  accentTitle?: ReactNode;
  description?: ReactNode;
  action?: ReactNode;
  align?: "center" | "left";
  tone?: "light" | "dark";
  /**
   * Editorial scale role. Only page banners and the primary featured section
   * keep the athletic slant; supporting sections use the upright editorial
   * voice with a slightly tighter all-caps size so the page has rhythm.
   */
  scale?: "primary" | "secondary";
  headingId: string;
};

/**
 * Editorial section header supporting both centered editorial headings
 * (Shop by Category, Featured Jerseys, Why Jersey Valley) and split
 * left-aligned headings with right-hand CTAs (New Arrivals).
 *
 * Typography contract:
 * - `scale="primary"`   → slanted sports display (featured banner only)
 * - `scale="secondary"` → upright display with a tighter, calmer cadence
 */
export function SectionHeading({
  eyebrow,
  title,
  accentTitle,
  description,
  action,
  align = "center",
  tone = "light",
  scale = "primary",
  headingId,
}: SectionHeadingProps) {
  const dark = tone === "dark";
  const centered = align === "center";
  const primary = scale === "primary";

  const accentTextClass = dark ? "text-cyan" : "text-accent-text";
  const titleClass = cn(
    "mt-2 font-display uppercase",
    primary
      ? "text-[clamp(2.25rem,4.8vw,3.75rem)] leading-[0.95] tracking-[-0.01em] -skew-x-6"
      : "text-[clamp(1.85rem,3.5vw,2.85rem)] leading-[1.03] tracking-[0.005em]",
    dark ? "text-white" : "text-ink",
  );

  const eyebrowClass = cn(
    "flex items-center gap-3 font-bold uppercase",
    primary
      ? "text-xs tracking-[0.26em]"
      : "jv-eyebrow text-[11px] tracking-[0.24em]",
    dark ? "text-white/80" : primary ? "text-muted" : "text-accent-text",
  );

  if (centered) {
    return (
      <div
        className={cn(
          "mx-auto flex flex-col items-center text-center",
          primary ? "max-w-3xl" : "max-w-2xl",
        )}
      >
        <SectionDash className={primary ? "mb-3" : "mb-2.5"} size={primary ? "md" : "sm"} />
        {eyebrow ? (
          <p className={eyebrowClass}>
            <span
              aria-hidden="true"
              className={cn(
                primary ? "h-0.5 w-4" : "h-px w-3",
                dark ? "bg-cyan" : "bg-accent-text",
              )}
            />
            <span>{eyebrow}</span>
            <span
              aria-hidden="true"
              className={cn(
                primary ? "h-0.5 w-4" : "h-px w-3",
                dark ? "bg-cyan" : "bg-accent-text",
              )}
            />
          </p>
        ) : null}

        <h2 id={headingId} className={titleClass}>
          <span>{title}</span>
          {accentTitle ? (
            <>
              {" "}
              <span className={accentTextClass}>{accentTitle}</span>
            </>
          ) : null}
        </h2>

        {description ? (
          <p
            className={cn(
              "mt-3 leading-relaxed",
              primary ? "max-w-2xl text-sm sm:text-base" : "max-w-xl text-sm",
              dark ? "text-white/75" : "text-muted",
            )}
          >
            {description}
          </p>
        ) : null}

        {action ? <div className="mt-5">{action}</div> : null}
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-5 sm:flex-row sm:items-end sm:justify-between">
      <div className={primary ? "max-w-2xl" : "max-w-xl"}>
        {eyebrow ? (
          <p className={eyebrowClass}>
            <SectionDash size="sm" />
            <span>{eyebrow}</span>
          </p>
        ) : null}

        <h2 id={headingId} className={titleClass}>
          <span>{title}</span>
          {accentTitle ? (
            <>
              {" "}
              <span className={accentTextClass}>{accentTitle}</span>
            </>
          ) : null}
        </h2>

        {description ? (
          <p
            className={cn(
              "mt-2.5 leading-relaxed",
              primary ? "max-w-xl text-sm sm:text-base" : "max-w-lg text-sm",
              dark ? "text-white/75" : "text-muted",
            )}
          >
            {description}
          </p>
        ) : null}
      </div>

      {action ? <div className="shrink-0">{action}</div> : null}
    </div>
  );
}

export default SectionHeading;
