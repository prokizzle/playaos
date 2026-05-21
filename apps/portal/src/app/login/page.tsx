import { headers } from "next/headers";
import { redirect } from "next/navigation";

import { buildAuthRedirectUrl } from "@/lib/login-redirect";

/**
 * Portal login route — thin server-side redirect to auth.playaos.app.
 * Per CLAUDE.md "Auth" section, the canonical login surface is apps/auth;
 * the portal just bounces to the per-camp branded login.
 *
 * Forwards the `redirect` or `return_to` query param as the auth app's
 * `return_to` so users land back at the page they were trying to reach
 * after sign-in. The portal middleware sets `?redirect=<originalPath>`
 * for unauthenticated requests (see apps/portal/src/middleware.ts).
 */
export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const h = await headers();
  const params = await searchParams;
  const host = h.get("host") ?? "";
  const baseDomain = process.env.NEXT_PUBLIC_BASE_DOMAIN ?? "playaos.app";

  // Accept either `redirect` (middleware-on-unauth path) or `return_to`.
  // Only forward values that look like internal paths — guards against
  // open-redirect attacks via `?redirect=https://evil.example`.
  const candidate = params.redirect ?? params.return_to;
  const first = Array.isArray(candidate) ? candidate[0] : candidate;
  const returnTo = typeof first === "string" && first.startsWith("/") && !first.startsWith("//") ? first : "/";

  redirect(buildAuthRedirectUrl(host, baseDomain, "/login", new URLSearchParams({ return_to: returnTo })));
}
