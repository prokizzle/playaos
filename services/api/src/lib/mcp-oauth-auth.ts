import type { AuthInfo } from "@modelcontextprotocol/server";
import { extractBearerToken, looksLikeSupabaseJwt, type SupabaseJwtClaims, verifySupabaseJwt } from "@playa-os/auth";
import { getGlobalAccountById, verifyPublicApiKey } from "@playa-os/db";

/**
 * Hosted `/mcp` OAuth Resource Server (PLA-961 / ADR-055, amended by ADR-058).
 *
 * The gift-layer "personal account" authenticates the hosted MCP with a Supabase
 * OAuth token. Two bearer shapes are accepted, both fail-closed:
 *   1. `pk_user_*` — the legacy personal API key (unchanged).
 *   2. A Supabase OAuth JWT — signature/issuer/expiry verified against the
 *      project JWKS, then **client-bound**: the token MUST carry a `client_id`
 *      claim (i.e. it was minted through the OAuth authorize flow for *some*
 *      registered client). A bare Supabase *session* token (login cookie,
 *      `aud=authenticated`, no `client_id`) is rejected — that closes the
 *      confused-deputy / passthrough hole for portal/platform session tokens.
 *
 * Why not pin one `client_id`? Hosted MCP connectors (ChatGPT) obtain their
 * client via **Dynamic Client Registration**, so their `client_id` is dynamic
 * and unknowable ahead of time, and Supabase's AS exposes no resource-indicator
 * (`aud`) scoping to bind against instead (ADR-058). So `/mcp` binds to
 * "authenticated via *an* OAuth client" and scopes every action to the token's
 * own `sub` — the gift-layer data (public marketplace posts, the caller's own
 * packing list) is low-severity and self-scoped, which bounds the blast radius.
 *
 * Collapse scope model: a verified token is write-capable — no read/write split
 * yet, so we grant `public:write`.
 */
export const MCP_PERSONAL_SCOPES = ["public:write"] as const;

/**
 * The Supabase Authorization Server issuer — advertised in the
 * `/.well-known/oauth-protected-resource` metadata (RFC 9728).
 */
export function mcpAuthServerIssuer(): string | undefined {
  const raw = process.env.NEXT_PUBLIC_SUPABASE_URL ?? process.env.SUPABASE_URL;
  if (!raw) return undefined;
  return `${raw.replace(/\/+$/, "")}/auth/v1`;
}

/**
 * Client binding. Accept a verified Supabase JWT only when it carries a
 * `client_id` (minted through the OAuth flow for a registered client) and a
 * `sub`; a bare session token (no `client_id`) is rejected. Otherwise undefined
 * (anonymous).
 */
export function bindMcpOAuthToken(token: string, claims: SupabaseJwtClaims): AuthInfo | undefined {
  const clientId = typeof claims.client_id === "string" ? claims.client_id.trim() : "";
  const supabaseUserId = typeof claims.sub === "string" ? claims.sub.trim() : "";
  if (clientId.length === 0 || supabaseUserId.length === 0) return undefined;
  return {
    token,
    clientId,
    scopes: [...MCP_PERSONAL_SCOPES],
    extra: {
      supabaseUserId,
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
 * client-bound Supabase OAuth JWT. Anonymous (undefined) when neither matches
 * — the anonymous read tools still work; write tools then report they need auth.
 */
export async function verifyMcpBearer(req: Request, bearerToken?: string): Promise<AuthInfo | undefined> {
  const token = bearerToken ?? extractBearerToken(req.headers.get("authorization")) ?? undefined;
  if (!token) return undefined;

  const pkAuth = await verifyPkUserToken(token);
  if (pkAuth) return pkAuth;

  if (!looksLikeSupabaseJwt(token)) return undefined;

  const result = await verifySupabaseJwt(token);
  if (!result.ok) return undefined;

  const bound = bindMcpOAuthToken(token, result.claims);
  if (!bound) return undefined;

  // Apple account-delete marks global_accounts inactive; reject until token expiry.
  const account = await getGlobalAccountById(result.claims.sub);
  if (account?.status !== "active") return undefined;

  return bound;
}
