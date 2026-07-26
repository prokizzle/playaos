import type { AuthInfo } from "@modelcontextprotocol/sdk/server/auth/types.js";
import { extractBearerToken, looksLikeSupabaseJwt, type SupabaseJwtClaims, verifySupabaseJwt } from "@playa-os/auth";
import { verifyPublicApiKey } from "@playa-os/db";

/**
 * Hosted `/mcp` OAuth Resource Server (PLA-961 / ADR-055 Slice 1).
 *
 * The gift-layer "personal account" authenticates the hosted MCP with a Supabase
 * OAuth token minted for the org-less `mcp_personal` client. Two bearer shapes
 * are accepted, both fail-closed:
 *   1. `pk_user_*` — the legacy personal API key (unchanged).
 *   2. A Supabase OAuth JWT — signature/issuer/expiry verified against the
 *      project JWKS, then **audience-bound**: the token's `client_id` claim MUST
 *      equal the configured `mcp_personal` client. This rejects plain Supabase
 *      *session* tokens (no `client_id`) and tokens from any other OAuth client.
 *
 * Collapse scope model (Slice 1): a verified personal token is write-capable —
 * there is no read/write split yet, so we grant `public:write`.
 */
export const MCP_PERSONAL_SCOPES = ["public:write"] as const;

/** The org-less `mcp_personal` client id the `/mcp` resource server binds to. */
export function mcpPersonalClientId(): string | undefined {
  return process.env.MCP_PERSONAL_CLIENT_ID?.trim() || undefined;
}

/**
 * The Supabase Authorization Server issuer that mints `mcp_personal` tokens —
 * advertised in the `/.well-known/oauth-protected-resource` metadata (RFC 9728).
 */
export function mcpAuthServerIssuer(): string | undefined {
  const raw = process.env.NEXT_PUBLIC_SUPABASE_URL ?? process.env.SUPABASE_URL;
  if (!raw) return undefined;
  return `${raw.replace(/\/+$/, "")}/auth/v1`;
}

/**
 * Audience binding. Accept a verified Supabase JWT only when it was minted for
 * THE org-less `mcp_personal` client; otherwise return undefined (anonymous).
 */
export function bindMcpPersonalToken(
  token: string,
  claims: SupabaseJwtClaims,
  expectedClientId: string,
): AuthInfo | undefined {
  if (!claims.client_id || claims.client_id !== expectedClientId) return undefined;
  if (typeof claims.sub !== "string" || claims.sub.length === 0) return undefined;
  return {
    token,
    clientId: claims.client_id,
    scopes: [...MCP_PERSONAL_SCOPES],
    extra: {
      supabaseUserId: claims.sub,
      email: typeof claims.email === "string" ? claims.email : undefined,
    },
  };
}

/**
 * Resolve a `pk_user_*` bearer to the owning account. Returns undefined for a
 * missing/non-pk_user_/invalid/revoked key so the request proceeds anonymously.
 */
async function verifyPkUserToken(bearerToken: string): Promise<AuthInfo | undefined> {
  if (!bearerToken.startsWith("pk_user_")) return undefined;
  const verified = await verifyPublicApiKey(bearerToken);
  if (!verified) return undefined;
  return {
    token: bearerToken,
    clientId: verified.keyId,
    scopes: [...MCP_PERSONAL_SCOPES],
    extra: { supabaseUserId: verified.supabaseUserId, email: verified.email },
  };
}

/**
 * `withMcpAuth` verifier for `/mcp`: try the personal API key, then the
 * audience-bound Supabase OAuth JWT. Anonymous (undefined) when neither matches
 * — the anonymous read tools still work; write tools then report they need auth.
 */
export async function verifyMcpBearer(req: Request, bearerToken?: string): Promise<AuthInfo | undefined> {
  const token = bearerToken ?? extractBearerToken(req.headers.get("authorization")) ?? undefined;
  if (!token) return undefined;

  const pkAuth = await verifyPkUserToken(token);
  if (pkAuth) return pkAuth;

  const expectedClientId = mcpPersonalClientId();
  // Without the configured client id we cannot audience-bind — fail closed.
  if (!expectedClientId) return undefined;
  if (!looksLikeSupabaseJwt(token)) return undefined;

  const result = await verifySupabaseJwt(token);
  if (!result.ok) return undefined;
  return bindMcpPersonalToken(token, result.claims, expectedClientId);
}
