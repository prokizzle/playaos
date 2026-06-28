import { extractBearerToken, looksLikeSupabaseJwt, verifySupabaseJwt } from "@playa-os/auth";

/**
 * Authenticate a gift-layer PUBLIC account (M4) from a Supabase JWT.
 *
 * Unlike `getAuthenticatedUser` (which resolves a per-org profile), a public
 * account is just a signed-in `global_accounts` row with zero camps — so this
 * only validates the JWT and returns the Supabase user id + email. No org, no
 * profile lookup. Used to gate marketplace writes (post/flag).
 */
export interface PublicAccount {
  supabaseUserId: string;
  email: string | null;
}

export type PublicAccountResult =
  | { account: PublicAccount; error: null }
  | { account: null; error: string; status: 401 };

export async function getPublicAccount(authorizationHeader: string | null | undefined): Promise<PublicAccountResult> {
  const token = extractBearerToken(authorizationHeader);
  if (!token || !looksLikeSupabaseJwt(token)) {
    return { account: null, error: "Missing or invalid authorization header", status: 401 };
  }

  const result = await verifySupabaseJwt(token);
  if (!result.ok) {
    return { account: null, error: "Invalid or expired token", status: 401 };
  }

  return {
    account: {
      supabaseUserId: result.claims.sub,
      email: typeof result.claims.email === "string" ? result.claims.email : null,
    },
    error: null,
  };
}
