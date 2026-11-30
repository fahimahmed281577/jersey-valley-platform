"use client";

import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { STOREFRONT_PRODUCT_SIZES } from "@/lib/brand";
import { cn } from "@/lib/cn";
import { acquireScrollLock, releaseScrollLock } from "@/lib/scroll-lock";
import { useSiteSettings } from "@/components/storefront/SiteSettingsProvider";

type UnitMode = "cm" | "in";

function CloseIcon({ className }: { className?: string }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className ?? "h-5 w-5"}
    >
      <path d="M18 6 6 18M6 6l12 12" />
    </svg>
  );
}

export type SizeGuideModalProps = {
  open: boolean;
  onClose: () => void;
};

/**
 * PHASE 3 — SIZE GUIDE MODAL (refined in Phase 2: animated + fit callout)
 * ---------------------------------------------------------------------------
 * Includes:
 * - Size chart layout (S, M, L, XL, XXL)
 * - Measurement labels (Chest Width, Body Length, Shoulder Width, Sleeve Length)
 * - CM and Inches unit toggle support
 * - Fit callout note (athletic slim fit on Player Version kits)
 * - Strictly uses clearly marked TBC placeholders (no invented measurements)
 *   and explains that verified measurements will be added later.
 * - Animated via Framer Motion (GPU-only opacity/transform), scroll-locked,
 *   Esc to close, close button auto-focused.
 */
export function SizeGuideModal({ open, onClose }: SizeGuideModalProps) {
  const [unit, setUnit] = useState<UnitMode>("in");
  const closeRef = useRef<HTMLButtonElement>(null);
  const siteSettings = useSiteSettings();
  const cmsRowsBySize = new Map(
    siteSettings.operations.sizeGuideRows.map((row) => [row.size, row]),
  );

  function formatMeasurement(rawInches: string | undefined): string {
    if (!rawInches) return `TBC (${unitLabel})`;
    const num = Number(rawInches);
    if (!Number.isFinite(num) || num <= 0) return rawInches;
    if (unit === "cm") {
      return `${Math.round(num * 2.54)} cm`;
    }
    return `${rawInches}"`;
  }

  useEffect(() => {
    if (!open) return;
    acquireScrollLock();
    const focusTimer = window.setTimeout(() => closeRef.current?.focus(), 40);
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => {
      window.clearTimeout(focusTimer);
      document.removeEventListener("keydown", onKeyDown);
      releaseScrollLock();
    };
  }, [open, onClose]);

  const unitLabel = unit === "cm" ? "CM" : "IN";

  return (
    <AnimatePresence>
      {open ? (
          <motion.div
            className="fixed inset-0 z-50 flex items-center justify-center bg-obsidian/80 p-4 backdrop-blur-md"
            role="dialog"
            aria-modal="true"
            aria-labelledby="size-guide-modal-title"
            id="size-guide-modal"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.18 }}
            onClick={(e) => {
              if (e.target === e.currentTarget) onClose();
            }}
          >
            <motion.div
              className="flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden             rounded-2xl border border-cyan-bright/40 bg-white shadow-2xl"
            initial={{ opacity: 0, y: 16, scale: 0.975 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 10, scale: 0.985 }}
            transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
          >
            {/* Header */}
            <div className="flex items-center justify-between border-b border-cyan/20 bg-obsidian px-5 py-4 text-white sm:px-6">
              <div>
                <p                   className="text-[11px] font-bold uppercase tracking-[0.2em] text-cyan-bright">
                  Jersey Valley Fit Reference
                </p>
                <h2
                  id="size-guide-modal-title"
                  className="mt-0.5 font-display text-2xl uppercase tracking-tight text-white -skew-x-6"
                >
                  SIZE GUIDE
                </h2>
              </div>

              <button
                ref={closeRef}
                type="button"
                onClick={onClose}
                aria-label="Close Size Guide"
                className="inline-flex h-10 w-10 items-center justify-center rounded-full border border-white/25 text-white hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-bright"
              >
                <CloseIcon className="h-5 w-5" />
              </button>
            </div>

            {/* Body */}
            <div className="flex-1 overflow-y-auto p-5 sm:p-6">
              {/* Unit Switcher (CM / Inches) */}
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="font-sans text-sm font-bold uppercase tracking-[0.06em] text-ink">
                    Measurement Chart ({unitLabel})
                  </h3>
                  <p className="mt-0.5 text-xs text-muted">
                    Switch between Centimetres (CM) and Inches (IN).
                  </p>
                </div>

                <div
                  role="group"
                  aria-label="Measurement units"
                  className="inline-flex rounded-lg border border-line-strong/60 bg-bone p-1"
                >
                  <button
                    type="button"
                    onClick={() => setUnit("cm")}
                    aria-pressed={unit === "cm"}
                    className={cn(
                      "inline-flex h-8 items-center justify-center rounded-md px-3.5 text-xs font-bold uppercase tracking-[0.06em] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-text",
                      unit === "cm"
                        ? "bg-storm text-white shadow-xs"
                        : "text-ink hover:text-cyan-bright",
                    )}
                  >
                    CM
                  </button>
                  <button
                    type="button"
                    onClick={() => setUnit("in")}
                    aria-pressed={unit === "in"}
                    className={cn(
                      "inline-flex h-8 items-center justify-center rounded-md px-3.5 text-xs font-bold uppercase tracking-[0.06em] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-bright",
                      unit === "in"
                        ? "bg-storm text-white shadow-xs"
                        : "text-ink hover:text-cyan-bright",
                    )}
                  >
                    Inches
                  </button>
                </div>
              </div>

              {/* Fit callout note (CMS-editable) */}
              <div className="mt-4 rounded-xl border border-cyan-bright/35 bg-cyan-bright/10 p-3.5">
                <p className="border-l-2 border-cyan-bright pl-3 text-xs font-medium leading-relaxed text-ink">
                  <strong className="font-bold text-ink">Fit Guide:</strong>{" "}
                  {siteSettings.operations.sizeGuideFitNote}
                </p>
              </div>

              {/* Size Chart Table */}
              <div className="mt-5 overflow-x-auto rounded-xl border border-line/50">
                <table className="w-full min-w-[460px] border-collapse text-left text-xs sm:text-sm">
                  <thead>
                    <tr className="border-b border-line/50 bg-obsidian text-white">
                      <th scope="col" className="px-3.5 py-3 font-bold uppercase tracking-[0.06em]">
                        Size
                      </th>
                      <th scope="col" className="px-3.5 py-3 font-bold uppercase tracking-[0.06em]">
                        Chest Width ({unitLabel})
                      </th>
                      <th scope="col" className="px-3.5 py-3 font-bold uppercase tracking-[0.06em]">
                        Body Length ({unitLabel})
                      </th>
                      <th scope="col" className="px-3.5 py-3 font-bold uppercase tracking-[0.06em]">
                        Shoulder Width ({unitLabel})
                      </th>
                      <th scope="col" className="px-3.5 py-3 font-bold uppercase tracking-[0.06em]">
                        Sleeve Length ({unitLabel})
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line/35 bg-white">
                    {STOREFRONT_PRODUCT_SIZES.map((sz, idx) => {
                      const cmsRow = cmsRowsBySize.get(
                        sz as "S" | "M" | "L" | "XL" | "XXL",
                      );
                      return (
                        <tr
                          key={sz}
                          className={idx % 2 === 1 ? "bg-bone/35" : "bg-white"}
                        >
                          <th
                            scope="row"
                            className="px-3.5 py-3 font-bold text-ink"
                          >
                            {sz}
                          </th>
                          <td className="px-3.5 py-3 font-medium text-ink">
                            {formatMeasurement(cmsRow?.chestInches)}
                          </td>
                          <td className="px-3.5 py-3 font-medium text-ink">
                            {formatMeasurement(cmsRow?.lengthInches)}
                          </td>
                          <td className="px-3.5 py-3 font-medium text-muted">
                            TBC ({unitLabel})
                          </td>
                          <td className="px-3.5 py-3 font-medium text-muted">
                            TBC ({unitLabel})
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {/* Measurement Labels Explanation */}
              <div className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="rounded-lg border border-line/40 bg-bone/30 p-3">
                  <p className="text-xs font-bold uppercase tracking-[0.05em] text-ink">
                    Chest Width
                  </p>
                  <p className="mt-1 text-xs leading-normal text-muted">
                    Measured flat across the chest from underarm seam to underarm seam.
                  </p>
                </div>
                <div className="rounded-lg border border-line/40 bg-bone/30 p-3">
                  <p className="text-xs font-bold uppercase tracking-[0.05em] text-ink">
                    Body Length
                  </p>
                  <p className="mt-1 text-xs leading-normal text-muted">
                    Measured from the highest point of the shoulder collar down to the bottom hem.
                  </p>
                </div>
                <div className="rounded-lg border border-line/40 bg-bone/30 p-3">
                  <p className="text-xs font-bold uppercase tracking-[0.05em] text-ink">
                    Shoulder Width
                  </p>
                  <p className="mt-1 text-xs leading-normal text-muted">
                    Measured straight across the back from shoulder seam to shoulder seam.
                  </p>
                </div>
                <div className="rounded-lg border border-line/40 bg-bone/30 p-3">
                  <p className="text-xs font-bold uppercase tracking-[0.05em] text-ink">
                    Sleeve Length
                  </p>
                  <p className="mt-1 text-xs leading-normal text-muted">
                    Measured from the top shoulder seam down to the outer cuff edge.
                  </p>
                </div>
              </div>
            </div>

            {/* Footer */}
            <div className="flex items-center justify-end border-t border-line/40 bg-paper px-5 py-3.5 sm:px-6">
              <button
                type="button"
                onClick={onClose}
                className="inline-flex h-10 items-center justify-center rounded-lg bg-obsidian px-5 text-xs font-bold uppercase tracking-[0.08em] text-white hover:bg-cyan-bright/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-bright"
              >
                Close Size Guide
              </button>
            </div>
          </motion.div>
        </motion.div>
      ) : null}
    </AnimatePresence>
  );
}

export default SizeGuideModal;
