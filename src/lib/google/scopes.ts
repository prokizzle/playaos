// Google OAuth scope helpers — check, revoke, and manage granted scopes

import type { SupabaseClient } from "@supabase/supabase-js";

import { getGoogleTokens } from "./tokens";

/**
 * Check if a user has a specific Google OAuth scope granted.
 * Returns false if the user has no tokens at all.
 */
export async function hasScope(supabase: SupabaseClient, userId: string, scope: string): Promise<boolean> {
  const tokens = await getGoogleTokens(supabase, userId);
  if (!tokens) return false;
  return tokens.granted_scopes.includes(scope);
}

/**
 * Check if a user has ALL of the specified scopes granted.
 */
export async function hasAllScopes(
  supabase: SupabaseClient,
  userId: string,
  scopes: readonly string[],
): Promise<boolean> {
  const tokens = await getGoogleTokens(supabase, userId);
  if (!tokens) return false;
  return scopes.every((s) => tokens.granted_scopes.includes(s));
}

/**
 * Get the list of granted scopes for a user.
 * Returns empty array if no tokens exist.
 */
export async function getGrantedScopes(supabase: SupabaseClient, userId: string): Promise<string[]> {
  const tokens = await getGoogleTokens(supabase, userId);
  return tokens?.granted_scopes ?? [];
}

/**
 * Revoke the user's Google OAuth token entirely via Google's revoke endpoint.
 * After revoking, deletes the token record from the database.
 */
export async function revokeAllScopes(supabase: SupabaseClient, userId: string): Promise<void> {
  const tokens = await getGoogleTokens(supabase, userId);
  if (!tokens) return;

  // Revoke at Google
  await fetch(`https://oauth2.googleapis.com/revoke?token=${tokens.access_token}`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
  });

  // Delete from database
  await supabase.from("admin_google_tokens").delete().eq("user_id", userId);
}

/**
 * Remove specific scopes from a user's granted_scopes list.
 * If no scopes remain, fully revokes and deletes the token.
 *
 * Note: Google doesn't support partial scope revocation at the API level.
 * This only updates our local record. The actual Google token retains all
 * scopes until it's fully revoked. This is acceptable because we gate
 * features behind our local scope check (hasScope), not Google's token.
 */
export async function removeScopes(
  supabase: SupabaseClient,
  userId: string,
  scopesToRemove: readonly string[],
): Promise<void> {
  const tokens = await getGoogleTokens(supabase, userId);
  if (!tokens) return;

  const remaining = tokens.granted_scopes.filter((s) => !scopesToRemove.includes(s));

  if (remaining.length === 0) {
    // No scopes left — fully revoke
    await revokeAllScopes(supabase, userId);
    return;
  }

  // Update the stored scopes (token itself still works for all scopes)
  await supabase.from("admin_google_tokens").update({ granted_scopes: remaining }).eq("user_id", userId);
}

/**
 * Revoke Google OAuth token using client credentials.
 * Used by server-side disconnect flows.
 */
export async function revokeGoogleToken(token: string): Promise<boolean> {
  const response = await fetch(`https://oauth2.googleapis.com/revoke?token=${token}`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
  });
  return response.ok;
}
