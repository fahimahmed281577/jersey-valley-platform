import type { ReactNode } from "react";
import { cn } from "@/lib/cn";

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
  headingId: string;
};

/**
 * Editorial section header supporting both centered editorial headings
 * (Shop by Category, Featured Jerseys, Why Jersey Valley) and split
 * left-aligned headings with right-hand CTAs (New Arrivals).
 */
export function SectionHeading({
  eyebrow,
  title,
  accentTitle,
  description,
  action,
  align = "center",
  tone = "light",
  headingId,
}: SectionHeadingProps) {
  const dark = tone === "dark";
  const centered = align === "center";

  if (centered) {
    return (
      <div className="mx-auto flex max-w-3xl flex-col items-center text-center">
        <span
          aria-hidden="true"
          className="mb-3 block h-1 w-10 rounded-full bg-cyan"
        />
        {eyebrow ? (
          <p
            className={cn(
              "flex items-center gap-3 text-xs font-bold uppercase tracking-[0.26em]",
              dark ? "text-white/80" : "text-ink",
            )}
          >
            <span aria-hidden="true" className="h-0.5 w-4 bg-accent-text" />
            <span>{eyebrow}</span>
            <span aria-hidden="true" className="h-0.5 w-4 bg-accent-text" />
          </p>
        ) : null}

        <h2
          id={headingId}
          className={cn(
            "mt-2 font-display text-[clamp(2.25rem,4.8vw,3.75rem)] uppercase leading-[0.95] tracking-[-0.01em] -skew-x-6",
            dark ? "text-white" : "text-ink",
          )}
        >
          <span>{title}</span>
          {accentTitle ? (
            <>
              {" "}
              <span className={dark ? "text-cyan" : "text-accent-text"}>
                {accentTitle}
              </span>
            </>
          ) : null}
        </h2>

        {description ? (
          <p
            className={cn(
              "mt-3 max-w-2xl text-sm leading-relaxed sm:text-base",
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
      <div className="max-w-2xl">
        {eyebrow ? (
          <p
            className={cn(
              "flex items-center gap-2.5 text-xs font-bold uppercase tracking-[0.24em]",
              dark ? "text-white/80" : "text-ink",
            )}
          >
            <span aria-hidden="true" className="h-0.5 w-5 bg-cyan" />
            <span>{eyebrow}</span>
          </p>
        ) : null}

        <h2
          id={headingId}
          className={cn(
            "mt-2 font-display text-[clamp(2.35rem,5vw,3.85rem)] uppercase leading-[0.94] tracking-[-0.01em] -skew-x-6",
            dark ? "text-white" : "text-ink",
          )}
        >
          <span>{title}</span>
          {accentTitle ? (
            <>
              {" "}
              <span className={dark ? "text-cyan" : "text-accent-text"}>
                {accentTitle}
              </span>
            </>
          ) : null}
        </h2>

        {description ? (
          <p
            className={cn(
              "mt-2.5 max-w-xl text-sm leading-relaxed sm:text-base",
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
