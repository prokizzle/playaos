import { ImageResponse } from "next/og";

import { getPost, listPosts } from "@/lib/blog/posts";

// Static OG card per post — generated at build time, no external image service.
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";
export const alt = "The Build Log | PlayaOS";

export async function generateStaticParams() {
  return (await listPosts()).map((post) => ({ slug: post.slug }));
}

// Dusk palette (marketing.css) as literal hexes — Satori can't read CSS variables.
// The card uses the generic sans stack: Satori has no access to the app's
// next/font face, and loading the display font into `ImageResponse` would add a
// build-time fetch for a one-off card. The palette carries the brand here.
const NIGHT_DEEP = "#0e0d1c";
const NIGHT = "#1a1832";
const DUSK = "#4b2e57";
const BURNT = "#c2410c";
const EMBER = "#fbbf24";
const ALKALI = "#f5ede0";

export default async function Image({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const post = await getPost(slug);
  const title = post?.title ?? "The Build Log";

  return new ImageResponse(
    <div
      style={{
        width: "100%",
        height: "100%",
        display: "flex",
        flexDirection: "column",
        justifyContent: "space-between",
        padding: "72px 80px",
        color: ALKALI,
        backgroundColor: NIGHT_DEEP,
        backgroundImage: `radial-gradient(circle at 82% 108%, ${BURNT} 0%, ${DUSK} 34%, ${NIGHT} 62%, ${NIGHT_DEEP} 100%)`,
        fontFamily: "sans-serif",
      }}
    >
      <div style={{ display: "flex", alignItems: "center", gap: 16 }}>
        <div style={{ width: 16, height: 16, borderRadius: 9999, backgroundColor: EMBER }} />
        <div style={{ fontSize: 30, letterSpacing: 4, textTransform: "uppercase", color: EMBER }}>The Build Log</div>
      </div>

      <div style={{ display: "flex", fontSize: 72, fontWeight: 700, lineHeight: 1.1, maxWidth: 980 }}>{title}</div>

      <div style={{ display: "flex", justifyContent: "space-between", fontSize: 28, color: "#e8c39e" }}>
        <div>PlayaOS</div>
        <div>{post ? new Date(`${post.date}T00:00:00Z`).toISOString().slice(0, 10) : "playaos.app"}</div>
      </div>
    </div>,
    { ...size },
  );
}
