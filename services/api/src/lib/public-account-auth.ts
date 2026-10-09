import { extractBearerToken, looksLikeSupabaseJwt, verifySupabaseJwt } from "@playa-os/auth";
import { getGlobalAccountById, isAccountDeletionPending, verifyPublicApiKey } from "@playa-os/db";

/**
 * Authenticate a gift-layer PUBLIC account (M4/M6) from either a Supabase JWT
 * (the web session) or a personal `pk_user_*` API key (CLI/agents — M6.8).
 *
 * Unlike `getAuthenticatedUser` (which resolves a per-org profile), a public
 * account is just a signed-in `global_accounts` row with zero camps — so this
 * returns the Supabase user id + email. No org, no profile lookup. Used to gate
 * marketplace writes (post/flag/reply) for both the web dashboard and agents.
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
  if (!token) {
    return { account: null, error: "Missing or invalid authorization header", status: 401 };
  }

  // Personal API key path (pk_user_*): an agent/CLI acting as the account.
  if (token.startsWith("pk_user_")) {
    const verified = await verifyPublicApiKey(token);
    if (!verified) {
      return { account: null, error: "Invalid or revoked API key", status: 401 };
    }
    if (await isAccountDeletionPending(verified.supabaseUserId)) {
      return { account: null, error: "Account deletion is pending or completed", status: 401 };
    }
    return { account: { supabaseUserId: verified.supabaseUserId, email: verified.email }, error: null };
  }

  // Supabase JWT path (the web session).
  if (!looksLikeSupabaseJwt(token)) {
    return { account: null, error: "Missing or invalid authorization header", status: 401 };
  }

  const result = await verifySupabaseJwt(token);
  if (!result.ok) {
    return { account: null, error: "Invalid or expired token", status: 401 };
  }

  if (await isAccountDeletionPending(result.claims.sub)) {
    return { account: null, error: "Account deletion is pending or completed", status: 401 };
  }
  const account = await getGlobalAccountById(result.claims.sub);
  if (!account || account.status !== "active") {
    return { account: null, error: "Account is no longer active", status: 401 };
  }

  return {
    account: {
      supabaseUserId: result.claims.sub,
      email: typeof result.claims.email === "string" ? result.claims.email : account.email,
    },
    error: null,
  };
}
