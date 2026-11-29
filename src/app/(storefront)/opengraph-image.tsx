import { ImageResponse } from "next/og";

export const runtime = "nodejs";
export const alt = "Jersey Valley — Football Jerseys & Custom Kits in Bangladesh";
export const size = {
  width: 1200,
  height: 630,
};
export const contentType = "image/png";

const JERSEY_SILHOUETTE_PATH =
  "M104 42C116 33 130 28 143 26Q160 40 177 26C190 28 204 33 216 42L254 62L290 132L250 155L230 120L230 342Q160 356 90 342L90 120L70 155L30 132L66 62Z";

export default function StorefrontOpenGraphImage() {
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
            "radial-gradient(circle at 82% 28%, rgba(2, 239, 240, 0.22) 0%, rgba(15, 40, 47, 0.9) 48%, #082026 100%)",
          color: "#FFFFFF",
          padding: "56px 64px",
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

        {/* Header Row */}
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            width: "100%",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: "16px" }}>
            <div
              style={{
                width: "44px",
                height: "44px",
                borderRadius: "10px",
                backgroundColor: "#02EFF0",
                color: "#082026",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                fontWeight: 900,
                fontSize: "22px",
                letterSpacing: "-0.04em",
              }}
            >
              JV
            </div>
            <div style={{ display: "flex", flexDirection: "column" }}>
              <span
                style={{
                  fontSize: "28px",
                  fontWeight: 900,
                  letterSpacing: "0.06em",
                  color: "#FFFFFF",
                }}
              >
                JERSEY VALLEY
              </span>
              <span
                style={{
                  fontSize: "13px",
                  fontWeight: 700,
                  letterSpacing: "0.18em",
                  color: "#02EFF0",
                }}
              >
                BANGLADESH FOOTBALL KITS
              </span>
            </div>
          </div>

          <div
            style={{
              display: "flex",
              alignItems: "center",
              padding: "10px 18px",
              borderRadius: "8px",
              border: "1px solid rgba(2, 239, 240, 0.35)",
              backgroundColor: "rgba(15, 40, 47, 0.85)",
              fontSize: "15px",
              fontWeight: 700,
              letterSpacing: "0.08em",
              color: "#02EFF0",
            }}
          >
            CASH ON DELIVERY
          </div>
        </div>

        {/* Main Hero Row */}
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: "40px",
            flex: 1,
          }}
        >
          <div
            style={{
              display: "flex",
              flexDirection: "column",
              maxWidth: "700px",
            }}
          >
            <div
              style={{
                width: "68px",
                height: "6px",
                borderRadius: "999px",
                backgroundColor: "#02EFF0",
                marginBottom: "22px",
                display: "flex",
              }}
            />
            <div
              style={{
                fontSize: "64px",
                fontWeight: 900,
                lineHeight: 0.98,
                letterSpacing: "-0.02em",
                color: "#FFFFFF",
                display: "flex",
                flexDirection: "column",
              }}
            >
              <span>MATCHDAY KITS.</span>
              <span style={{ color: "#02EFF0" }}>BUILT FOR FANS.</span>
            </div>
            <div
              style={{
                marginTop: "22px",
                fontSize: "24px",
                lineHeight: 1.35,
                color: "rgba(255, 255, 255, 0.82)",
                display: "flex",
              }}
            >
              Club, National Team &amp; Retro football jerseys with custom name
              &amp; number printing across Bangladesh.
            </div>
          </div>

          {/* Right-side Graphic Badge (pure SVG path + HTML overlay, zero SVG <text>) */}
          <div
            style={{
              width: "310px",
              height: "330px",
              borderRadius: "24px",
              border: "1px solid rgba(2, 239, 240, 0.28)",
              backgroundColor: "rgba(15, 40, 47, 0.72)",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              position: "relative",
              flexShrink: 0,
            }}
          >
            <svg width="230" height="260" viewBox="0 0 320 368">
              <path
                d={JERSEY_SILHOUETTE_PATH}
                fill="#0F282F"
                stroke="#02EFF0"
                strokeWidth="4"
                strokeLinejoin="round"
              />
            </svg>
            <div
              style={{
                position: "absolute",
                inset: 0,
                display: "flex",
                flexDirection: "column",
                alignItems: "center",
                justifyContent: "center",
                paddingTop: "12px",
              }}
            >
              <span
                style={{
                  fontSize: "18px",
                  fontWeight: 800,
                  letterSpacing: "0.22em",
                  color: "#FFFFFF",
                }}
              >
                VALLEY
              </span>
              <span
                style={{
                  fontSize: "92px",
                  fontWeight: 900,
                  lineHeight: 1,
                  color: "#02EFF0",
                  marginTop: "4px",
                }}
              >
                10
              </span>
            </div>
          </div>
        </div>

        {/* Footer Strip (ASCII BDT to avoid remote font fetch) */}
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            borderTop: "1px solid rgba(255, 255, 255, 0.14)",
            paddingTop: "20px",
            fontSize: "16px",
            color: "rgba(255, 255, 255, 0.75)",
          }}
        >
          <div style={{ display: "flex", gap: "24px" }}>
            <span>Inside Sylhet BDT 70</span>
            <span>|</span>
            <span>Outside Sylhet BDT 120</span>
            <span>|</span>
            <span>Custom Name &amp; Number</span>
          </div>
          <span style={{ fontWeight: 700, color: "#02EFF0" }}>
            ORDER ONLINE - PAY ON DELIVERY
          </span>
        </div>
      </div>
    ),
    { ...size },
  );
}
