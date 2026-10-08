import { forwardToSupabaseAuth } from "@/lib/oauth-facade";

/**
 * Ends the session behind a bearer access token (ADR-102 amendment).
 * Forwards to Supabase `/auth/v1/logout`, keeping the query string so callers
 * pass `?scope=local`. The user's OAuth grant is left in place.
 */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function POST(request: Request) {
  return forwardToSupabaseAuth(request, "/logout", ["authorization"]);
}
