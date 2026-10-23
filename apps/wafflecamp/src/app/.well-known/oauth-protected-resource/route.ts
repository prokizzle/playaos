import { protectedResourceHandler } from "mcp-handler";

import { hiddenUnderPlayaos } from "@/lib/playaos/dispositions";
import { getSupabaseProjectUrl } from "@/lib/supabase/env";

// OAuth 2.0 Protected Resource Metadata (RFC 9728) for the MCP server at /api/mcp.
// ChatGPT and other MCP clients fetch this to discover which OAuth authorization
// server can mint tokens for the protected resource. Supabase Auth is that server;
// its issuer is the GoTrue base URL (`{supabaseUrl}/auth/v1`), which exposes its own
// `/.well-known/oauth-authorization-server` metadata (authorization, token, registration
// endpoints). DCR is enabled in supabase/config.toml.

function authServerIssuerUrl(): string {
  // Use the canonical *.supabase.co project URL via getSupabaseProjectUrl(), which
  // prefers NEXT_PUBLIC_SUPABASE_URL then falls back to SUPABASE_URL. Not
  // getSupabaseUrl() — that one prefers SUPABASE_URL, which may point at a custom
  // auth subdomain (e.g. auth.wafflecamp.com) used for cookie scoping but not
  // guaranteed to serve OAuth discovery / DCR endpoints.
  const base = getSupabaseProjectUrl();
  if (!base) {
    throw new Error("NEXT_PUBLIC_SUPABASE_URL (or SUPABASE_URL) is not configured");
  }
  // `new URL` handles trailing slashes (no double-slash) and rejects non-absolute
  // base URLs.
  return new URL("/auth/v1", base).toString();
}

// CORS headers for browser-based MCP clients. RFC 9728 metadata is intentionally
// public, so `*` is appropriate — any MCP client should be able to discover the
// auth server from any origin. Max-Age caches the preflight for an hour to reduce
// repeat OPTIONS volume from chatty discovery clients.
const CORS_HEADERS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization",
  "Access-Control-Max-Age": "3600",
};

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request): Promise<Response> {
  // The MCP resource this describes is hidden under PlayaOS (ADR-103 D6).
  const hidden = hiddenUnderPlayaos();
  if (hidden) return hidden;
  // Build the handler per-request so a missing env var surfaces as a 500 on
  // request rather than crashing the route at module init (which would break
  // the page tree on cold boot). Wrap in try/catch so the 500 still carries
  // CORS_HEADERS — without them, browser MCP clients see a CORS error instead
  // of a readable failure.
  try {
    const baseHandler = protectedResourceHandler({
      authServerUrls: [authServerIssuerUrl()],
    });
    const res = await baseHandler(request);
    const headers = new Headers(res.headers);
    for (const [k, v] of Object.entries(CORS_HEADERS)) headers.set(k, v);
    return new Response(res.body, { status: res.status, statusText: res.statusText, headers });
  } catch (err) {
    return new Response(
      JSON.stringify({
        error: "metadata_unavailable",
        error_description: err instanceof Error ? err.message : "unknown",
      }),
      {
        status: 500,
        headers: { ...CORS_HEADERS, "Content-Type": "application/json" },
      },
    );
  }
}

// OPTIONS preflight uses the same single CORS_HEADERS source as GET so
// browser-based MCP clients see consistent allow-origin / allow-methods /
// allow-headers on both the preflight and the actual fetch.
export function OPTIONS(): Response {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
}
