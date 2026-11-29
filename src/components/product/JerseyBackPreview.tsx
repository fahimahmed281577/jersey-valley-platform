"use client";

import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { JV_DURATION, JV_EASE } from "@/components/motion/motion-config";
import { cn } from "@/lib/cn";

export interface JerseyBackPreviewProps {
  /** Uppercase custom nameplate (max 12 chars validated by caller). */
  customName: string;
  /** Custom kit number (0-99 validated by caller). */
  customNumber: string;
  /** Optional club / team label shown in the preview header badge. */
  clubLabel?: string;
  /** Optional className for outer wrapper. */
  className?: string;
}

const JERSEY_BACK_SILHOUETTE =
  "M104 42C116 33 130 28 143 26Q160 40 177 26C190 28 204 33 216 42L254 62L290 132L250 155L230 120L230 342Q160 356 90 342L90 120L70 155L30 132L66 62Z";

const BACK_COLLAR_PATH =
  "M132 30C145 26 175 26 188 30C181 42 170 46 160 46C150 46 139 42 132 30Z";

function resolveNameFontSize(len: number): number {
  if (len <= 6) return 26;
  if (len <= 9) return 22;
  return 18.5;
}

/**
 * Live Custom Name & Number Jersey-Back Preview.
 * Pure SVG + athletic typography in dark stadium slate with cyan accent trim.
 * Fixed height prevents layout shift (CLS = 0) across 375px and desktop viewports.
 */
export function JerseyBackPreview({
  customName,
  customNumber,
  clubLabel,
  className,
}: JerseyBackPreviewProps) {
  const prefersReducedMotion = useReducedMotion();
  const displayName = customName.trim().toUpperCase();
  const displayNumber = customNumber.trim();
  const hasCustomPrint = Boolean(displayName || displayNumber);

  const previewName = displayName || "YOUR NAME";
  const previewNumber = displayNumber || "10";
  const nameFontSize = resolveNameFontSize(previewName.length);

  return (
    <div
      data-testid="jersey-back-preview"
      className={cn(
        "relative overflow-hidden rounded-xl border border-storm/80 bg-ink-deep text-white shadow-xs",
        className,
      )}
    >
      {/* Subtle stadium floodlight radial glow */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0"
        style={{
          backgroundImage:
            "radial-gradient(65% 70% at 50% 38%, rgba(2,239,240,0.16) 0%, rgba(15,40,47,0.88) 58%, rgba(8,32,38,1) 100%)",
        }}
      />

      {/* Top status strip */}
      <div className="relative z-10 flex items-center justify-between gap-2 border-b border-white/10 px-3.5 py-2">
        <div className="flex min-w-0 items-center gap-2">
          <span
            aria-hidden="true"
            className={cn(
              "h-2 w-2 shrink-0 rounded-full transition-colors duration-200",
              hasCustomPrint ? "bg-cyan shadow-[0_0_8px_#02EFF0]" : "bg-white/35",
            )}
          />
          <span className="truncate text-[11px] font-bold uppercase tracking-[0.08em] text-white/90">
            Live Back Print Preview
          </span>
        </div>
        <span className="shrink-0 rounded bg-white/10 px-2 py-0.5 text-[10px] font-bold uppercase tracking-[0.08em] text-cyan">
          {hasCustomPrint ? "Custom Active" : clubLabel ? clubLabel : "Back View"}
        </span>
      </div>

      {/* Fixed-height SVG stage (zero CLS) */}
      <div className="relative z-10 flex h-[216px] w-full items-center justify-center px-4 py-3 sm:h-[232px]">
        <svg
          viewBox="0 0 320 368"
          role="img"
          aria-label={
            hasCustomPrint
              ? `Live jersey back preview with name ${displayName || "none"} and number ${displayNumber || "none"}`
              : "Live jersey back preview placeholder"
          }
          className="h-full w-auto max-w-full drop-shadow-[0_14px_24px_rgba(0,0,0,0.55)]"
        >
          <defs>
            <linearGradient
              id="jv-preview-slate"
              x1="0%"
              y1="0%"
              x2="100%"
              y2="100%"
            >
              <stop offset="0%" stopColor="#163943" />
              <stop offset="55%" stopColor="#0F282F" />
              <stop offset="100%" stopColor="#081C22" />
            </linearGradient>
            <linearGradient
              id="jv-preview-sheen"
              x1="0%"
              y1="0%"
              x2="0%"
              y2="100%"
            >
              <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.1" />
              <stop offset="50%" stopColor="#FFFFFF" stopOpacity="0" />
              <stop offset="100%" stopColor="#000000" stopOpacity="0.24" />
            </linearGradient>
            <clipPath id="jv-preview-clip">
              <path d={JERSEY_BACK_SILHOUETTE} />
            </clipPath>
          </defs>

          {/* Main jersey body */}
          <path
            d={JERSEY_BACK_SILHOUETTE}
            fill="url(#jv-preview-slate)"
            stroke="rgba(2, 239, 240, 0.45)"
            strokeWidth="2.5"
            strokeLinejoin="round"
          />

          {/* Subtle shoulder / side athletic panels */}
          <g clipPath="url(#jv-preview-clip)">
            <path
              d="M90 120L104 120L104 352L90 352Z"
              fill="#02EFF0"
              opacity="0.16"
            />
            <path
              d="M216 120L230 120L230 352L216 352Z"
              fill="#02EFF0"
              opacity="0.16"
            />
            {/* Mesh fabric vertical micro-lines */}
            <line
              x1="120"
              y1="40"
              x2="120"
              y2="348"
              stroke="#FFFFFF"
              strokeOpacity="0.04"
              strokeWidth="1"
            />
            <line
              x1="160"
              y1="40"
              x2="160"
              y2="352"
              stroke="#FFFFFF"
              strokeOpacity="0.04"
              strokeWidth="1"
            />
            <line
              x1="200"
              y1="40"
              x2="200"
              y2="348"
              stroke="#FFFFFF"
              strokeOpacity="0.04"
              strokeWidth="1"
            />
            {/* Sleeve cuff cyan accents */}
            <path
              d="M30 124L72 148L67 156L26 132Z"
              fill="#02EFF0"
              opacity="0.85"
            />
            <path
              d="M290 124L248 148L253 156L294 132Z"
              fill="#02EFF0"
              opacity="0.85"
            />
            {/* Subtle fabric shading */}
            <rect
              x="0"
              y="0"
              width="320"
              height="368"
              fill="url(#jv-preview-sheen)"
            />
          </g>

          {/* Back collar with cyan rim */}
          <path
            d={BACK_COLLAR_PATH}
            fill="#07181D"
            stroke="#02EFF0"
            strokeWidth="2.5"
            strokeLinejoin="round"
          />

          {/* Tiny authentic neck-tape emblem */}
          <rect
            x="151"
            y="55"
            width="18"
            height="3"
            rx="1.5"
            fill="#02EFF0"
            opacity="0.7"
          />

          {/* Live Uppercase Nameplate */}
          <AnimatePresence mode="wait" initial={false}>
            <motion.text
              key={`name-${previewName}-${hasCustomPrint ? "live" : "ph"}`}
              x="160"
              y="112"
              textAnchor="middle"
              fill={displayName ? "#FFFFFF" : "rgba(255,255,255,0.34)"}
              fontFamily="var(--font-barlow-condensed), 'Arial Narrow', Impact, sans-serif"
              fontWeight="800"
              fontSize={nameFontSize}
              letterSpacing="2.4"
              initial={
                prefersReducedMotion ? false : { opacity: 0.45, y: -3 }
              }
              animate={{ opacity: 1, y: 0 }}
              exit={prefersReducedMotion ? undefined : { opacity: 0.35, y: 2 }}
              transition={{ duration: JV_DURATION.fast, ease: JV_EASE }}
            >
              {previewName}
            </motion.text>
          </AnimatePresence>

          {/* Live Bold Kit Number */}
          <AnimatePresence mode="wait" initial={false}>
            <motion.text
              key={`num-${previewNumber}-${hasCustomPrint ? "live" : "ph"}`}
              x="160"
              y="246"
              textAnchor="middle"
              fill={displayNumber ? "#02EFF0" : "rgba(2,239,240,0.28)"}
              stroke={displayNumber ? "#082026" : "none"}
              strokeWidth={displayNumber ? "2" : "0"}
              paintOrder="stroke"
              fontFamily="var(--font-barlow-condensed), 'Arial Narrow', Impact, sans-serif"
              fontWeight="900"
              fontSize="132"
              letterSpacing="-2"
              initial={
                prefersReducedMotion
                  ? false
                  : { opacity: 0.4, scale: 0.96 }
              }
              animate={{ opacity: 1, scale: 1 }}
              exit={
                prefersReducedMotion
                  ? undefined
                  : { opacity: 0.35, scale: 0.97 }
              }
              transition={{ duration: JV_DURATION.fast, ease: JV_EASE }}
              style={{ transformOrigin: "160px 205px" }}
            >
              {previewNumber}
            </motion.text>
          </AnimatePresence>

          {/* Bottom hem micro-stitch */}
          <path
            d="M96 334Q160 347 224 334"
            fill="none"
            stroke="#02EFF0"
            strokeOpacity="0.28"
            strokeWidth="1.5"
            strokeDasharray="4 4"
          />
        </svg>
      </div>

      {/* Live readout footer */}
      <div
        aria-live="polite"
        className="relative z-10 flex items-center justify-between gap-2 border-t border-white/10 bg-ink-deep/90 px-3.5 py-2 text-[11px]"
      >
        <span className="truncate text-white/75">
          {hasCustomPrint
            ? "Custom back print ready for cart"
            : "Type a name or number above to personalize"}
        </span>
        <span className="shrink-0 font-mono font-bold text-cyan">
          {displayName || "—"} #{displayNumber || "—"}
        </span>
      </div>
    </div>
  );
}

export default JerseyBackPreview;
