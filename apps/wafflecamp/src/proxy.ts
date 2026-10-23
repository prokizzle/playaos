import { type NextRequest, NextResponse } from "next/server";

import { isSystemIngressPath, legacyWriteFreezeResponse } from "@/lib/legacy-write-freeze";
import { isMaintenanceMode, shouldServeMaintenance } from "@/lib/maintenance-mode";
import { updateSession } from "@/lib/supabase/middleware";

export async function proxy(request: NextRequest) {
  const freezeResponse = legacyWriteFreezeResponse(request);
  if (freezeResponse) return freezeResponse;

  // These exclusions previously lived in the matcher. Match all API/dynamic
  // paths first so an image-like suffix cannot bypass the write-freeze gate.
  const pathname = request.nextUrl.pathname;
  const routeOwnedAuth = ["/api/mcp", "/api/sentry-example-api", "/monitoring", "/.well-known"];
  const imageRead =
    !/^\/api\/(member|admin)(\/|$)/.test(pathname) &&
    ["GET", "HEAD"].includes(request.method) &&
    /\.(svg|png|jpg|jpeg|gif|webp)$/.test(pathname);
  if (
    isSystemIngressPath(pathname) ||
    routeOwnedAuth.some((prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`)) ||
    imageRead
  )
    return NextResponse.next();

  if (/^\/api\/(member|admin)(\/|$)/.test(request.nextUrl.pathname)) {
    if (process.env.MOBILE_MAINTENANCE_MODE === "true" && request.headers.has("authorization")) {
      return NextResponse.json(
        { error: "The mobile app is temporarily paused while camp systems are upgraded.", code: "MOBILE_MAINTENANCE" },
        { status: 503, headers: { "Retry-After": "3600", "Cache-Control": "no-store" } },
      );
    }
    // These routes validate their own bearer tokens; do not apply browser session middleware.
    return NextResponse.next();
  }
  // Site-wide maintenance gate (`MAINTENANCE_MODE=true`, default off). While it
  // is on, never touch Supabase — the database may be the thing under
  // maintenance — so exempt paths (/maintenance, /api/**, /_next/**) pass
  // through without a session refresh and everything else gets the page.
  if (isMaintenanceMode()) {
    if (!shouldServeMaintenance(request.nextUrl.pathname)) {
      return NextResponse.next();
    }

    const url = request.nextUrl.clone();
    url.pathname = "/maintenance";
    // 503 (not the rewrite's default 200) so clients and crawlers honour Retry-After.
    const response = NextResponse.rewrite(url, { status: 503 });
    response.headers.set("Retry-After", "3600");
    return response;
  }

  return await updateSession(request);
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
