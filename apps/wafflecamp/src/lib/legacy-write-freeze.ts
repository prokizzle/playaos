import { type NextRequest, NextResponse } from "next/server";

import { globalBackend } from "@/lib/playaos/flag";

const SYSTEM_PREFIXES = ["/api/webhooks", "/api/cron", "/api/queue", "/monitoring"];

export function isSystemIngressPath(pathname: string): boolean {
  return SYSTEM_PREFIXES.some((prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`));
}

/** Human ingress must stop before privileged legacy helpers can bypass database RLS. */
export function legacyWriteFreezeResponse(request: NextRequest): NextResponse | null {
  if (process.env.LEGACY_WRITE_FREEZE !== "true" || globalBackend() !== "legacy") return null;
  const pathname = request.nextUrl.pathname;
  if (isSystemIngressPath(pathname)) return null;

  const read = request.method === "GET" || request.method === "HEAD";
  if (read && (pathname === "/maintenance" || pathname === "/icon.webp")) return NextResponse.next();

  const headers = { "Retry-After": "3600", "Cache-Control": "no-store" };
  if (!read || pathname === "/api" || pathname.startsWith("/api/")) {
    return NextResponse.json(
      { error: "Legacy camp writes are temporarily paused for migration.", code: "LEGACY_WRITE_FREEZE" },
      { status: 503, headers },
    );
  }
  const url = request.nextUrl.clone();
  url.pathname = "/maintenance";
  url.search = "";
  return NextResponse.rewrite(url, { status: 503, headers });
}
