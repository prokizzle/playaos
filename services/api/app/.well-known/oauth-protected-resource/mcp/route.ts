import { MCP_OAUTH_SCOPES } from "@playaos/mcp";
import { generateProtectedResourceMetadata, getPublicOrigin, metadataCorsOptionsRequestHandler } from "mcp-handler";

import { mcpAuthServerIssuer } from "../../../../src/lib/mcp-oauth-auth";

/**
 * OAuth 2.0 Protected Resource Metadata for the hosted `/mcp` server
 * (RFC 9728, PLA-961 / ADR-055 Slice 1). MCP clients fetch this to discover the
 * authorization server (Supabase) after a 401 `WWW-Authenticate` response.
 *
 * Path-inserted form: the resource `{origin}/mcp` is described at
 * `{origin}/.well-known/oauth-protected-resource/mcp`.
 */
export const dynamic = "force-dynamic";

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
  "Access-Control-Allow-Headers": "*",
} as const;

export function GET(req: Request): Response {
  const issuer = mcpAuthServerIssuer();
  if (!issuer) {
    return Response.json(
      { error: "server_misconfigured", error_description: "Supabase authorization server is not configured" },
      { status: 500, headers: CORS_HEADERS },
    );
  }

  const metadata = generateProtectedResourceMetadata({
    authServerUrls: [issuer],
    resourceUrl: `${getPublicOrigin(req)}/mcp`,
    additionalMetadata: {
      // Advertise only scopes the Supabase OAuth Server can issue. The resource
      // server maps a verified personal token to its internal write capability.
      scopes_supported: [...MCP_OAUTH_SCOPES],
      bearer_methods_supported: ["header"],
    },
  });

  return Response.json(metadata, {
    headers: { ...CORS_HEADERS, "Cache-Control": "public, max-age=3600" },
  });
}

export const OPTIONS = metadataCorsOptionsRequestHandler();
