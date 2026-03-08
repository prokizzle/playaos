import { headers } from "next/headers";
import { ImageResponse } from "next/og";

import { resolveOrgFromHost } from "@/lib/org-context";

export const runtime = "nodejs";
export const contentType = "image/png";
export const size = { width: 1200, height: 630 };
export const dynamic = "force-dynamic";

export default async function OgImage() {
  const hdrs = await headers();
  const host = hdrs.get("x-org-host") ?? hdrs.get("host") ?? "";

  let org: { name: string; slug: string; customDomain: string | null } | null = null;
  try {
    org = await resolveOrgFromHost(host);
  } catch {
    // Fall through to marketing OG
  }

  // Marketing page — return static image with caching
  if (!org) {
    const { readFile } = await import("node:fs/promises");
    const { join } = await import("node:path");
    const imgBuffer = await readFile(join(process.cwd(), "public/marketing/og-playaos.png"));
    return new Response(imgBuffer, {
      headers: {
        "Content-Type": "image/png",
        "Cache-Control": "public, max-age=86400, s-maxage=604800",
      },
    });
  }

  const BASE_DOMAIN = process.env.NEXT_PUBLIC_BASE_DOMAIN ?? "playaos.app";
  const subtitle = org.customDomain ?? `${org.slug}.${BASE_DOMAIN}`;

  // Camp page — generate dynamic OG image
  return new ImageResponse(
    <div
      style={{
        width: "100%",
        height: "100%",
        display: "flex",
        flexDirection: "column",
        justifyContent: "center",
        alignItems: "flex-start",
        padding: "60px 80px",
        background: "linear-gradient(135deg, #1e1b4b 0%, #7c3aed 40%, #f97316 80%, #fbbf24 100%)",
        fontFamily: "sans-serif",
      }}
    >
      {/* Camp name */}
      <div
        style={{
          fontSize: 72,
          fontWeight: 800,
          color: "white",
          lineHeight: 1.1,
          maxWidth: "900px",
          marginBottom: "16px",
        }}
      >
        {org.name}
      </div>

      {/* Subtitle */}
      <div
        style={{
          fontSize: 28,
          color: "rgba(255, 255, 255, 0.85)",
          marginBottom: "auto",
        }}
      >
        {subtitle}
      </div>

      {/* Footer */}
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "flex-end",
          width: "100%",
        }}
      >
        <div
          style={{
            fontSize: 20,
            color: "rgba(255, 255, 255, 0.5)",
          }}
        >
          Powered by PlayaOS
        </div>
      </div>
    </div>,
    { ...size },
  );
}
