import { NextResponse } from "next/server";

import { clerkMiddleware, createRouteMatcher } from "@clerk/nextjs/server";

const BASE_DOMAIN = process.env.NEXT_PUBLIC_BASE_DOMAIN ?? "playaos.app";

// Routes that never need auth — check both portal and platform paths
const isPublicRoute = createRouteMatcher([
  "/",
  "/apply(.*)",
  "/api/webhooks/(.*)",
  "/api/cron/(.*)",
  "/api/booking/(.*)",
  "/api/orgs/slug-check",
  "/terms",
  "/privacy",
  "/unsubscribed",
  "/studio(.*)",
  "/sign-in(.*)",
  "/sign-up(.*)",
]);

export default clerkMiddleware(async (auth, request) => {
  const host = request.headers.get("host") ?? "";
  const hostname = host.split(":")[0];

  // --- Platform dashboard (app.) ---
  if (hostname === `app.${BASE_DOMAIN}`) {
    if (!isPublicRoute(request)) await auth.protect();
    return NextResponse.next();
  }

  // --- Marketing site (www. or base domain) ---
  if (hostname === BASE_DOMAIN || hostname === `www.${BASE_DOMAIN}`) {
    return NextResponse.next();
  }

  // --- Org portal (subdomain or custom domain) ---
  // Inject the host so server components can resolve the org via x-org-host header.
  // Actual org DB lookup is deferred to layouts/pages (cached per-request via React cache).
  const response = NextResponse.next();
  response.headers.set("x-org-host", host);

  if (!isPublicRoute(request)) {
    await auth.protect();
  }

  return response;
});

export const config = {
  matcher: [
    // Skip Next.js internals and all static files, unless found in search params
    "/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)",
  ],
};
