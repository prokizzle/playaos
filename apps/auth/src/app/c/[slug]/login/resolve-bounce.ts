"use server";

import { campHostUrl } from "@/lib/host-url";
import { sanitizeSessionRelativePath } from "@/lib/session-relative-path";

/**
 * Resolve the post-login bounce URL for a camp session.
 *
 * Always returns `{slug}.{BASE_DOMAIN}` — never a verified custom domain.
 * Auth/portal Supabase cookies are scoped to `.{BASE_DOMAIN}` (ADR-090 risk note);
 * bouncing to a custom host would drop the session and loop. Cross-host apps need
 * the ADR-086 member-token handoff, not a cookie-bearing redirect.
 */
export async function resolveCampBounceUrl(slug: string, returnTo: string | null): Promise<string | null> {
  const path = sanitizeSessionRelativePath(returnTo) ?? "/";
  return campHostUrl(slug, path);
}
