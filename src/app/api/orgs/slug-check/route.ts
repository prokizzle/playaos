import { type NextRequest, NextResponse } from "next/server";

import { eq } from "drizzle-orm";

import { db } from "@/lib/drizzle";
import { organizations } from "@/lib/drizzle/schema/schema";

const RESERVED = new Set(["app", "www", "api", "studio", "status", "docs", "help", "admin"]);

export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  const slug = searchParams.get("slug")?.toLowerCase();

  if (!slug) return NextResponse.json({ available: false, reason: "missing" });
  if (RESERVED.has(slug)) return NextResponse.json({ available: false, reason: "reserved" });
  if (!/^[a-z0-9-]{2,30}$/.test(slug)) return NextResponse.json({ available: false, reason: "invalid" });

  const existing = await db.query.organizations.findFirst({
    where: eq(organizations.slug, slug),
    columns: { id: true },
  });

  return NextResponse.json({ available: !existing });
}
