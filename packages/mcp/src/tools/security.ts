/**
 * Scopes the Supabase OAuth Server actually advertises and can issue.
 *
 * `/mcp` maps a verified OAuth token to the internal `public:write` capability;
 * that internal capability is deliberately not requested from Supabase because
 * its OAuth Server does not support custom resource scopes.
 */
export const MCP_OAUTH_SCOPES = ["openid", "profile", "email"] as const;

const REQUIRED_ACCOUNT_SECURITY_SCHEMES = [{ type: "oauth2", scopes: [...MCP_OAUTH_SCOPES] }] as const;

/**
 * Mark a hosted MCP tool as account-required for ChatGPT's tool scanner.
 *
 * The current MCP TypeScript SDK exposes security schemes through `_meta`;
 * keep this helper central so every tool on the account-gated `/mcp` surface
 * advertises the same policy.
 */
export function requiredAccountToolMeta(meta: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    ...meta,
    securitySchemes: REQUIRED_ACCOUNT_SECURITY_SCHEMES,
  };
}
