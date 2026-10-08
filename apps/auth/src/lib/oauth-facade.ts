import { getSupabasePublishableKey, getSupabaseUrl } from "@/lib/supabase/env";

/**
 * PlayaOS-hosted face of the Supabase OAuth 2.1 server (ADR-102 amendment).
 *
 * External OAuth clients (waffles-admin first) talk to `auth.playaos.app`
 * instead of `{SUPABASE_URL}/auth/v1`, so they never hold a Supabase URL and
 * the authorization server can move without reconfiguring them. Tokens are
 * unchanged: they are still issued by Supabase with the PlayaOS issuer, which
 * is what `memberAuth` verifies.
 */
export function supabaseAuthUrl(path: string, search = ""): string {
  return `${getSupabaseUrl()}/auth/v1${path}${search}`;
}

/**
 * Forward a request to a Supabase Auth endpoint and relay the response as-is.
 * Adds the publishable `apikey` the Supabase gateway expects. The body is
 * passed through untouched and never logged: it carries client secrets,
 * authorization codes and refresh tokens.
 */
export async function forwardToSupabaseAuth(
  request: Request,
  path: string,
  forwardHeaders: readonly string[],
): Promise<Response> {
  const headers = new Headers({ apikey: getSupabasePublishableKey() });
  for (const name of forwardHeaders) {
    const value = request.headers.get(name);
    if (value) headers.set(name, value);
  }

  const upstream = await fetch(supabaseAuthUrl(path, new URL(request.url).search), {
    method: "POST",
    headers,
    body: await request.text(),
    cache: "no-store",
    // Never follow a redirect: it would resend client secrets, codes and refresh tokens to another URL.
    redirect: "manual",
  });

  // RFC 6749 §5.1: token responses carry both headers.
  const responseHeaders = new Headers({ "Cache-Control": "no-store", Pragma: "no-cache" });
  const contentType = upstream.headers.get("content-type");
  if (contentType) responseHeaders.set("content-type", contentType);
  return new Response(upstream.body, { status: upstream.status, headers: responseHeaders });
}
