import { forwardToSupabaseAuth } from "@/lib/oauth-facade";

/**
 * OAuth 2.1 token endpoint (ADR-102 amendment): authorization-code and
 * refresh-token grants, forwarded server-to-server to Supabase.
 */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function POST(request: Request) {
  return forwardToSupabaseAuth(request, "/oauth/token", ["content-type", "authorization"]);
}
