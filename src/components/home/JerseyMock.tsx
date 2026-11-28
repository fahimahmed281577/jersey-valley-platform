import type { JerseyColourway, JerseyPattern } from "@/lib/concepts";
import { cn } from "@/lib/cn";

/**
 * Conceptual jersey illustration — a placeholder for real product photography.
 * Supports both Front View (`view="front"`) and Back View (`view="back"`), plus
 * live Custom Name & Number rendering on the back of the shirt for the Phase 3
 * Product Details customizer.
 */

const JERSEY_PATH =
  "M104 52C116 42 128 38 140 36Q160 64 180 36C192 38 204 42 216 52L252 70L286 140L248 162L228 126L228 352Q160 368 92 352L92 126L72 162L34 140L68 70Z";

const COLLAR_FRONT_PATH =
  "M128 42C142 34 152 34 160 46C168 34 178 34 192 42C184 58 170 66 160 66C150 66 136 58 128 42Z";

const COLLAR_FRONT_INNER =
  "M137 44C147 40 154 40 160 50C166 40 173 40 183 44C176 55 168 59 160 59C152 59 144 55 137 44Z";

const COLLAR_BACK_PATH =
  "M130 40C144 35 176 35 190 40C184 50 172 54 160 54C148 54 136 50 130 40Z";

function PatternOverlay({
  pattern,
  accent,
  view,
}: {
  pattern: JerseyPattern;
  accent: string;
  view: "front" | "back";
}) {
  const backOpacity = view === "back" ? 0.32 : 1;

  switch (pattern) {
    case "sash":
      return (
        <g opacity={backOpacity}>
          <rect
            x="-80"
            y="168"
            width="480"
            height="54"
            fill={accent}
            transform={view === "back" ? "rotate(33 160 200)" : "rotate(-33 160 200)"}
          />
          <rect
            x="-80"
            y="228"
            width="480"
            height="7"
            fill={accent}
            opacity="0.55"
            transform={view === "back" ? "rotate(33 160 200)" : "rotate(-33 160 200)"}
          />
        </g>
      );
    case "stripes":
      return (
        <g opacity={view === "back" ? 0.35 : 0.92}>
          {[104, 128, 152, 176, 200, 224].map((x) => (
            <rect key={x} x={x} y="24" width="10" height="360" fill={accent} />
          ))}
        </g>
      );
    case "halves":
      return (
        <rect
          x={view === "back" ? "0" : "160"}
          y="0"
          width="160"
          height="400"
          fill={accent}
          opacity={view === "back" ? 0.45 : 1}
        />
      );
    case "hoops":
      return (
        <g opacity={view === "back" ? 0.35 : 0.95}>
          {[112, 176, 240, 304].map((y) => (
            <rect key={y} x="24" y={y} width="272" height="20" fill={accent} />
          ))}
        </g>
      );
    case "pinstripe":
      return (
        <g opacity={view === "back" ? 0.3 : 0.65}>
          {Array.from({ length: 11 }, (_, i) => 100 + i * 12).map((x) => (
            <rect key={x} x={x} y="24" width="2.5" height="360" fill={accent} />
          ))}
        </g>
      );
    case "retro":
      return (
        <g opacity={backOpacity}>
          <path d="M92 244H228V352H92Z" fill={accent} opacity="0.9" />
          <path d="M92 128L160 196L228 128V160L160 228L92 160Z" fill={accent} opacity="0.45" />
          <rect x="92" y="236" width="136" height="6" fill={accent} opacity="0.7" />
        </g>
      );
    case "plain":
    default:
      return <path d="M104 52L140 36L160 118L92 128Z" fill={accent} opacity="0.35" />;
  }
}

export type JerseyMockProps = {
  colourway: JerseyColourway;
  /** Unique instance id — required because SVG defs need document-unique ids. */
  uid: string;
  view?: "front" | "back";
  customName?: string;
  customNumber?: string;
  className?: string;
};

export function JerseyMock({
  colourway,
  uid,
  view = "front",
  customName,
  customNumber,
  className,
}: JerseyMockProps) {
  const { body, accent, trim, outline, pattern } = colourway;
  const clipId = `jersey-clip-${uid}-${view}`;
  const sheenId = `jersey-sheen-${uid}-${view}`;
  const meshId = `jersey-mesh-${uid}-${view}`;

  const isDarkBody = body === "#0F282F";
  const printFill = isDarkBody ? "#FFFFFF" : "#0F282F";
  const printStroke = isDarkBody ? "#02EFF0" : "#FFFFFF";

  const displayName = (customName?.trim() || (view === "back" ? "YOUR NAME" : "")).toUpperCase();
  const displayNumber = customNumber?.trim() || (view === "back" ? "10" : "");
  const isPlaceholderPrint = !customName?.trim() && !customNumber?.trim();

  return (
    <svg
      viewBox="0 0 320 400"
      className={cn("h-full w-full", className)}
      aria-hidden="true"
      focusable="false"
    >
      <defs>
        <clipPath id={clipId}>
          <path d={JERSEY_PATH} />
        </clipPath>
        <linearGradient id={sheenId} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#FFFFFF" stopOpacity="0.22" />
          <stop offset="0.42" stopColor="#FFFFFF" stopOpacity="0" />
          <stop offset="1" stopColor="#000000" stopOpacity="0.2" />
        </linearGradient>
        <pattern id={meshId} width="7" height="7" patternUnits="userSpaceOnUse">
          <circle cx="1.1" cy="1.1" r="0.65" fill="#000000" opacity="0.16" />
        </pattern>
      </defs>

      <path d={JERSEY_PATH} fill={body} stroke={outline} strokeOpacity="0.18" strokeWidth="2" />

      <g clipPath={`url(#${clipId})`}>
        <PatternOverlay pattern={pattern} accent={accent} view={view} />
        <rect x="0" y="0" width="320" height="400" fill={`url(#${meshId})`} opacity="0.5" />
        <rect x="0" y="0" width="320" height="400" fill={`url(#${sheenId})`} />

        {view === "front" ? (
          <>
            <line
              x1="160"
              y1="70"
              x2="160"
              y2="346"
              stroke={outline}
              strokeOpacity="0.1"
              strokeWidth="1"
            />
            {/* Conceptual chest badge mark on front view */}
            <circle
              cx="188"
              cy="112"
              r="11"
              fill={trim}
              fillOpacity="0.22"
              stroke={trim}
              strokeWidth="1.8"
            />
          </>
        ) : (
          <>
            {/* Back shoulder yoke seam */}
            <path
              d="M92 98Q160 112 228 98"
              stroke={outline}
              strokeOpacity="0.22"
              strokeWidth="1.5"
              fill="none"
            />
            {/* Back Print Panel for Custom Name & Number */}
            <g
              className="jv-print-group"
              opacity={isPlaceholderPrint ? 0.55 : 0.98}
            >
              {displayName ? (
                <text
                  key={`name-${displayName}`}
                  x="160"
                  y="124"
                  textAnchor="middle"
                  fill={printFill}
                  stroke={printStroke}
                  strokeWidth="0.6"
                  paintOrder="stroke"
                  fontFamily="var(--font-display), 'Arial Narrow', sans-serif"
                  fontWeight="700"
                  fontSize={displayName.length > 10 ? "18" : "21"}
                  letterSpacing="2"
                  className="jv-print-text"
                >
                  {displayName}
                </text>
              ) : null}

              {displayNumber ? (
                <text
                  key={`num-${displayNumber}`}
                  x="160"
                  y="246"
                  textAnchor="middle"
                  fill={printFill}
                  stroke={printStroke}
                  strokeWidth="2.5"
                  paintOrder="stroke"
                  fontFamily="var(--font-display), 'Arial Narrow', sans-serif"
                  fontWeight="700"
                  fontSize="118"
                  letterSpacing="-2"
                  className="jv-print-text"
                >
                  {displayNumber}
                </text>
              ) : null}
            </g>
          </>
        )}

        <path d="M93 336Q160 350 227 336" stroke={trim} strokeWidth="8" fill="none" />
        <path d="M40 136L74 156" stroke={trim} strokeWidth="9" strokeLinecap="round" />
        <path d="M280 136L246 156" stroke={trim} strokeWidth="9" strokeLinecap="round" />
      </g>

      {view === "front" ? (
        <>
          <path d={COLLAR_FRONT_PATH} fill={trim} />
          <path d={COLLAR_FRONT_INNER} fill={body} opacity="0.55" />
        </>
      ) : (
        <path d={COLLAR_BACK_PATH} fill={trim} />
      )}

      <path d={JERSEY_PATH} fill="none" stroke={outline} strokeOpacity="0.22" strokeWidth="2" />
    </svg>
  );
}

export default JerseyMock;
