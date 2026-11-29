"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { CATEGORY_LABELS } from "@/types/catalogue";
import { cn } from "@/lib/cn";

const QUICK_LINKS = [
  { href: "/shop?category=club", label: CATEGORY_LABELS.club },
  { href: "/shop?category=national", label: CATEGORY_LABELS.national },
  { href: "/shop?category=retro", label: CATEGORY_LABELS.retro },
] as const;

function ShirtOffIcon({ className }: { className?: string }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
    >
      <path d="M9 3.5 5 5.5 3 9.5l3 1.5V20h12v-9l3-1.5-2-4-4-2-3 2-3-2Z" />
      <path d="m16.5 9.5 4 4M20.5 9.5l-4 4" />
    </svg>
  );
}

function SpinnerIcon({ className }: { className?: string }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.2"
      strokeLinecap="round"
      className={cn(className, "jv-spinner")}
    >
      <path d="M12 3a9 9 0 1 0 9 9" />
    </svg>
  );
}

export type CatalogFallbackCardProps = {
  title: string;
  description: string;
};

/**
 * Polished catalogue-unavailable fallback (Phase 2 CRO).
 * Replaces the plain text panels on the homepage catalogue sections with:
 * a soft icon, clear hierarchy, a client-side "Retry" action
 * (`router.refresh()` re-runs the server catalogue fetch), and quick links
 * to the three collection categories so the visitor is never at a dead end.
 */
export function CatalogFallbackCard({ title, description }: CatalogFallbackCardProps) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [showSpin, setShowSpin] = useState(false);

  function handleRetry() {
    setShowSpin(true);
    startTransition(() => {
      router.refresh();
    });
  }

  return (
    <div className="mt-10 rounded-2xl border border-line/50 bg-bone/30 px-6 py-12 text-center sm:py-14">
      <span className="inline-flex h-14 w-14 items-center justify-center rounded-2xl border border-line/50 bg-white text-accent-text shadow-xs">
        <ShirtOffIcon className="h-7 w-7" />
      </span>

      <p className="mt-4 font-display text-2xl uppercase tracking-tight text-ink -skew-x-6">
        {title}
      </p>
      <p className="mx-auto mt-2 max-w-md text-sm leading-relaxed text-muted">
        {description}
      </p>

      {/* Quick links — never a dead end */}
      <div className="mx-auto mt-5 flex max-w-md flex-wrap items-center justify-center gap-2">
        {QUICK_LINKS.map((link) => (
          <Link
            key={link.href}
            href={link.href}
            className="inline-flex h-9 items-center rounded-lg border border-line-strong/60 bg-white px-3.5 text-xs font-bold uppercase tracking-[0.05em] text-ink transition-colors hover:border-storm hover:bg-bone focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-text"
          >
            {link.label}
          </Link>
        ))}
      </div>

      <div className="mt-6">
        <button
          type="button"
          onClick={handleRetry}
          disabled={isPending}
          className="jv-press inline-flex h-11 items-center justify-center gap-2 rounded-lg bg-storm px-6 text-xs font-bold uppercase tracking-[0.08em] text-white hover:bg-ink-soft focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-text disabled:cursor-wait disabled:opacity-80"
        >
          {showSpin || isPending ? <SpinnerIcon className="h-4 w-4" /> : null}
          <span>{isPending ? "Refreshing…" : "Retry"}</span>
        </button>
      </div>
    </div>
  );
}

export default CatalogFallbackCard;
