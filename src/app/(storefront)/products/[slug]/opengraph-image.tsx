import fs from "node:fs";
import path from "node:path";
import { ImageResponse } from "next/og";
import { fetchCatalogueProductBySlug } from "@/lib/server/catalogue-service";

export const runtime = "nodejs";
export const alt = "Jersey Valley Product Share Card";
export const size = {
  width: 1200,
  height: 630,
};
export const contentType = "image/png";

const JERSEY_SILHOUETTE_PATH =
  "M104 42C116 33 130 28 143 26Q160 40 177 26C190 28 204 33 216 42L254 62L290 132L250 155L230 120L230 342Q160 356 90 342L90 120L70 155L30 132L66 62Z";

function formatOgBDT(amount: number): string {
  return `BDT ${Math.round(amount).toLocaleString("en-US")}`;
}

/**
 * Safely resolves a local PNG/JPEG image under `public/` into a data URI
 * supported by `next/og` (Satori). Returns `null` for unsupported formats
 * (e.g. WebP) or missing files so the card gracefully falls back to a crisp
 * jersey silhouette without ever throwing.
 */
function resolveOgImageSource(imageUrl?: string | null): string | null {
  if (!imageUrl) return null;
  const cleanUrl = imageUrl.split("?")[0]?.trim() ?? "";
  const lower = cleanUrl.toLowerCase();
  const isPng = lower.endsWith(".png");
  const isJpeg = lower.endsWith(".jpg") || lower.endsWith(".jpeg");
  if (!isPng && !isJpeg) return null;

  if (cleanUrl.startsWith("https://")) {
    return cleanUrl;
  }

  if (cleanUrl.startsWith("/")) {
    try {
      const publicRoot = path.resolve(process.cwd(), "public");
      const candidate = path.resolve(publicRoot, cleanUrl.slice(1));
      if (!candidate.startsWith(publicRoot + path.sep)) {
        return null;
      }
      if (!fs.existsSync(candidate)) {
        return null;
      }
      const buffer = fs.readFileSync(candidate);
      const mime = isPng ? "image/png" : "image/jpeg";
      return `data:${mime};base64,${buffer.toString("base64")}`;
    } catch {
      return null;
    }
  }

  return null;
}

export default async function ProductOpenGraphImage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  let product = null;
  try {
    const { slug } = await params;
    const result = await fetchCatalogueProductBySlug(slug);
    if (result.ok && result.product) {
      product = result.product;
    }
  } catch {
    product = null;
  }

  const title = product?.name ?? "Jersey Valley Football Kits";
  const categoryTag = product
    ? `${product.category.toUpperCase()} - ${product.club.toUpperCase()}`
    : "OFFICIAL-GRADE FOOTBALL KITS";
  const subtitle = product
    ? `${product.season} - ${product.categoryLabel} - Custom Name & Number Available`
    : "Club, National Team & Retro football jerseys with Cash on Delivery across Bangladesh.";
  const priceLabel =
    product && product.priceBDT !== null
      ? formatOgBDT(product.priceBDT)
      : "CASH ON DELIVERY";
  const imageSrc = resolveOgImageSource(product?.imageUrl);
  const baseHex = product?.colourway?.body ?? "#0F282F";
  const accentHex = product?.colourway?.accent ?? "#02EFF0";

  return new ImageResponse(
    (
      <div
        style={{
          width: "1200px",
          height: "630px",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          backgroundColor: "#082026",
          backgroundImage:
            "radial-gradient(circle at 80% 35%, rgba(2, 239, 240, 0.2) 0%, rgba(15, 40, 47, 0.9) 52%, #082026 100%)",
          color: "#FFFFFF",
          padding: "52px 60px",
          fontFamily: "sans-serif",
          position: "relative",
        }}
      >
        {/* Top cyan accent stripe */}
        <div
          style={{
            position: "absolute",
            top: 0,
            left: 0,
            right: 0,
            height: "8px",
            backgroundColor: "#02EFF0",
            display: "flex",
          }}
        />

        {/* Brand Header */}
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            width: "100%",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: "14px" }}>
            <div
              style={{
                width: "40px",
                height: "40px",
                borderRadius: "9px",
                backgroundColor: "#02EFF0",
                color: "#082026",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                fontWeight: 900,
                fontSize: "20px",
              }}
            >
              JV
            </div>
            <span
              style={{
                fontSize: "24px",
                fontWeight: 900,
                letterSpacing: "0.06em",
                color: "#FFFFFF",
              }}
            >
              JERSEY VALLEY
            </span>
          </div>

          <div
            style={{
              display: "flex",
              padding: "8px 16px",
              borderRadius: "8px",
              backgroundColor: "rgba(2, 239, 240, 0.14)",
              border: "1px solid rgba(2, 239, 240, 0.4)",
              fontSize: "14px",
              fontWeight: 800,
              letterSpacing: "0.1em",
              color: "#02EFF0",
            }}
          >
            {categoryTag}
          </div>
        </div>

        {/* Center Content */}
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: "44px",
            flex: 1,
          }}
        >
          {/* Left Copy Column */}
          <div
            style={{
              display: "flex",
              flexDirection: "column",
              maxWidth: "660px",
            }}
          >
            <div
              style={{
                fontSize: title.length > 34 ? "46px" : "56px",
                fontWeight: 900,
                lineHeight: 1.04,
                letterSpacing: "-0.02em",
                color: "#FFFFFF",
                display: "flex",
              }}
            >
              {title}
            </div>

            <div
              style={{
                marginTop: "18px",
                fontSize: "22px",
                lineHeight: 1.35,
                color: "rgba(255, 255, 255, 0.8)",
                display: "flex",
              }}
            >
              {subtitle}
            </div>

            {/* Price & COD Badges */}
            <div
              style={{
                marginTop: "32px",
                display: "flex",
                alignItems: "center",
                gap: "16px",
              }}
            >
              <div
                style={{
                  display: "flex",
                  padding: "14px 26px",
                  borderRadius: "12px",
                  backgroundColor: "#02EFF0",
                  color: "#082026",
                  fontSize: "28px",
                  fontWeight: 900,
                  letterSpacing: "-0.01em",
                }}
              >
                {priceLabel}
              </div>

              <div
                style={{
                  display: "flex",
                  padding: "14px 20px",
                  borderRadius: "12px",
                  border: "1px solid rgba(255, 255, 255, 0.22)",
                  backgroundColor: "rgba(15, 40, 47, 0.85)",
                  color: "#FFFFFF",
                  fontSize: "16px",
                  fontWeight: 700,
                  letterSpacing: "0.06em",
                }}
              >
                PAY ON DELIVERY
              </div>
            </div>
          </div>

          {/* Right Product Image / Fallback Silhouette Stage */}
          <div
            style={{
              width: "360px",
              height: "360px",
              borderRadius: "24px",
              border: "1px solid rgba(2, 239, 240, 0.3)",
              backgroundColor: "rgba(15, 40, 47, 0.78)",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              padding: "20px",
              position: "relative",
              flexShrink: 0,
            }}
          >
            {imageSrc ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={imageSrc}
                alt={title}
                width={310}
                height={310}
                style={{
                  width: "310px",
                  height: "310px",
                  objectFit: "contain",
                }}
              />
            ) : (
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  position: "relative",
                  width: "240px",
                  height: "270px",
                }}
              >
                <svg width="240" height="270" viewBox="0 0 320 368">
                  <path
                    d={JERSEY_SILHOUETTE_PATH}
                    fill={baseHex}
                    stroke="#02EFF0"
                    strokeWidth="4"
                    strokeLinejoin="round"
                  />
                  <rect
                    x="110"
                    y="148"
                    width="100"
                    height="14"
                    rx="7"
                    fill={accentHex}
                    opacity="0.85"
                  />
                </svg>
                <div
                  style={{
                    position: "absolute",
                    inset: 0,
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    paddingTop: "48px",
                    fontSize: "76px",
                    fontWeight: 900,
                    color: "#02EFF0",
                  }}
                >
                  JV
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Footer Bar */}
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            borderTop: "1px solid rgba(255, 255, 255, 0.14)",
            paddingTop: "18px",
            fontSize: "15px",
            color: "rgba(255, 255, 255, 0.72)",
          }}
        >
          <span>Nationwide Bangladesh Delivery - Inside Sylhet BDT 70 - Outside Sylhet BDT 120</span>
          <span style={{ fontWeight: 700, color: "#02EFF0" }}>JERSEY VALLEY</span>
        </div>
      </div>
    ),
    { ...size },
  );
}
