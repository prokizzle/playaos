import { ImageResponse } from "next/og";
import type { NextRequest } from "next/server";

import { APP_CONFIG } from "@/config/app-config";
import { getSharePreviewForPath, OG_IMAGE_PATH_PARAM } from "@/lib/og/share-preview";

export const dynamic = "force-dynamic";

/**
 * OG preview image for shared portal links (1200×630), referenced by the login page's
 * generateMetadata(). Publicly reachable (allowlisted in middleware), so it only renders
 * text from the share-preview map — never caller-supplied text: paths that only hit the
 * generic /admin fallback 404 (bounding output to the finite set of mapped routes), and
 * the URL pill shows the matched route, not the raw path.
 */
export async function GET(request: NextRequest) {
  const preview = getSharePreviewForPath(request.nextUrl.searchParams.get(OG_IMAGE_PATH_PARAM));
  if (!preview || preview.generic) {
    return new Response("Not found", { status: 404 });
  }

  return new ImageResponse(
    <div
      style={{
        width: "100%",
        height: "100%",
        display: "flex",
        flexDirection: "column",
        justifyContent: "space-between",
        backgroundColor: "#1c1410",
        backgroundImage: "linear-gradient(135deg, #1c1410 0%, #2b1d12 60%, #3a2413 100%)",
        color: "#faf6f0",
        padding: "72px 80px",
        fontFamily: "sans-serif",
      }}
    >
      <div style={{ display: "flex", alignItems: "center", gap: 20 }}>
        <div
          style={{
            display: "flex",
            width: 28,
            height: 28,
            borderRadius: 8,
            backgroundColor: "#f59e0b",
          }}
        />
        <div style={{ display: "flex", fontSize: 30, letterSpacing: 4, color: "#f59e0b", fontWeight: 700 }}>
          {APP_CONFIG.name.toUpperCase()} · ADMIN
        </div>
      </div>
      <div style={{ display: "flex", flexDirection: "column", gap: 28 }}>
        <div style={{ display: "flex", fontSize: 78, fontWeight: 700, lineHeight: 1.1 }}>{preview.title}</div>
        <div style={{ display: "flex", fontSize: 34, color: "#d6c7b2", lineHeight: 1.4 }}>{preview.description}</div>
      </div>
      <div
        style={{
          display: "flex",
          alignSelf: "flex-start",
          fontSize: 26,
          color: "#a58f6f",
          backgroundColor: "rgba(245, 158, 11, 0.12)",
          border: "1px solid rgba(245, 158, 11, 0.35)",
          borderRadius: 999,
          padding: "10px 26px",
        }}
      >
        {`${new URL(APP_CONFIG.url).host}${preview.route}`}
      </div>
    </div>,
    { width: 1200, height: 630 },
  );
}
