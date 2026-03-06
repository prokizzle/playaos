import { clerkMiddleware, createRouteMatcher } from "@clerk/nextjs/server";
import { NextResponse } from "next/server";

const ROLE_LEVELS: Record<string, number> = {
  applicant: 1,
  member: 2,
  admin: 3,
  super_admin: 4,
};

type UserRole = keyof typeof ROLE_LEVELS;

function hasRole(userRole: string | null, requiredRole: UserRole): boolean {
  const userLevel = ROLE_LEVELS[userRole ?? "applicant"] ?? 0;
  const requiredLevel = ROLE_LEVELS[requiredRole] ?? 0;
  return userLevel >= requiredLevel;
}

const isPublicRoute = createRouteMatcher([
  "/",
  "/login(.*)",
  "/apply(.*)",
  "/auth/(.*)",
  "/terms",
  "/privacy",
  "/unsubscribed",
  "/checkout(.*)",
  "/api/webhooks/(.*)",
  "/api/cron/(.*)",
  "/api/member/(.*)",
  "/api/admin/(.*)",
  "/studio(.*)",
  "/sentry-example-page",
]);

export const proxy = clerkMiddleware(async (auth, request) => {
  if (request.nextUrl.searchParams.has("_sanity_c")) {
    request.headers.set("x-sanity-preview", "1");
  }

  if (isPublicRoute(request)) return;

  const { userId, sessionClaims } = await auth.protect();
  const role = (sessionClaims?.publicMetadata as { role?: string })?.role ?? "applicant";

  const pathname = request.nextUrl.pathname;

  if (pathname.startsWith("/admin") && !hasRole(role, "admin")) {
    return NextResponse.redirect(new URL("/member/dashboard", request.url));
  }

  if (pathname.startsWith("/member") && !hasRole(role, "member")) {
    return NextResponse.redirect(new URL("/apply", request.url));
  }
});

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$|monitoring).*)",
  ],
};
