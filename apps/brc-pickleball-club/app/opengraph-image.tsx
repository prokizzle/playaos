import { ImageResponse } from "next/og";
import { readFile } from "node:fs/promises";
import { join } from "node:path";

export const alt = "Black Rock City Pickleball Club — Pickleball on the playa";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default async function OpengraphImage() {
  // Satori (next/og) renders <img> with HTTP or data URLs. Read the
  // co-located logo from disk and embed as base64 — the documented
  // Next 16 pattern, since Turbopack doesn't yet support
  // fetch(new URL(..., import.meta.url)) for binary assets. PNG (not
  // WebP) because Satori's image decoder doesn't reliably handle WebP.
  const logoBuf = await readFile(join(process.cwd(), "app", "logo.png"));
  const logoSrc = `data:image/png;base64,${logoBuf.toString("base64")}`;

  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          padding: "72px 80px",
          background: "#F0EAD6",
          color: "#1A2E1A",
          fontFamily: "sans-serif",
        }}
      >
        {/* Top bar — brand */}
        <div style={{ display: "flex", alignItems: "center", gap: 24 }}>
          <img src={logoSrc} alt="" width={120} height={120} />
          <div
            style={{
              display: "flex",
              fontSize: 26,
              letterSpacing: 4,
              textTransform: "uppercase",
              color: "#2E5E3E",
              fontWeight: 800,
            }}
          >
            Black Rock City Pickleball Club
          </div>
        </div>

        {/* Center — headline */}
        <div
          style={{
            display: "flex",
            flexDirection: "column",
            lineHeight: 0.95,
            letterSpacing: -3,
          }}
        >
          <div
            style={{
              display: "flex",
              fontSize: 144,
              fontWeight: 900,
              color: "#1A2E1A",
            }}
          >
            Pickleball
          </div>
          <div
            style={{
              display: "flex",
              fontSize: 144,
              fontWeight: 900,
              color: "#1A2E1A",
            }}
          >
            on the playa.
          </div>
        </div>

        {/* Bottom — meta */}
        <div
          style={{
            display: "flex",
            alignItems: "flex-end",
            justifyContent: "space-between",
            fontSize: 26,
          }}
        >
          <div style={{ display: "flex", color: "#5C5240", fontWeight: 600 }}>
            Black Rock City · 2026
          </div>
          <div
            style={{
              display: "flex",
              alignItems: "center",
              gap: 12,
              color: "#E85D2C",
              fontWeight: 800,
            }}
          >
            <div
              style={{
                display: "flex",
                width: 10,
                height: 10,
                borderRadius: 5,
                background: "#E85D2C",
              }}
            />
            Now accepting applications
          </div>
        </div>
      </div>
    ),
    size,
  );
}
