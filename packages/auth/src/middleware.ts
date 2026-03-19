/**
 * Next.js middleware helper — wraps Clerk's clerkMiddleware.
 *
 * Usage in app middleware files:
 *   import { authMiddleware } from "@playa-os/auth";
 *   export default authMiddleware({ publicRoutes: ["/login"] });
 */

import type { NextRequest } from "next/server";

import { clerkMiddleware, createRouteMatcher } from "@clerk/nextjs/server";

export interface AuthMiddlewareOptions {
  publicRoutes?: string[];
  ignoredRoutes?: string[];
}

export function authMiddleware(options?: AuthMiddlewareOptions) {
  const publicRoutes = options?.publicRoutes ?? [];
  const ignoredRoutes = options?.ignoredRoutes ?? [];

  const isPublic = createRouteMatcher(publicRoutes);
  const isIgnored = ignoredRoutes.length > 0 ? createRouteMatcher(ignoredRoutes) : null;

  return clerkMiddleware(async (auth, req: NextRequest) => {
    if (isIgnored?.(req)) return;
    if (!isPublic(req)) {
      await auth.protect();
    }
  });
}

export { createRouteMatcher };
