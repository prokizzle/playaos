// Google OAuth scope helpers — check, revoke, and manage granted scopes

import { dbAdmin } from "@playa-os/db/client";
import { adminGoogleTokens } from "@playa-os/db/schema";
import { eq } from "drizzle-orm";

import { deleteGoogleTokens, getGoogleTokens } from "./tokens";

/**
 * Check if a user has a specific Google OAuth scope granted.
 * Returns false if the user has no tokens at all.
 */
export async function hasScope(userId: string, scope: string): Promise<boolean> {
  const tokens = await getGoogleTokens(userId);
  if (!tokens) return false;
  return tokens.granted_scopes.includes(scope);
}

/**
 * Check if a user has ALL of the specified scopes granted.
 */
export async function hasAllScopes(userId: string, scopes: readonly string[]): Promise<boolean> {
  const tokens = await getGoogleTokens(userId);
  if (!tokens) return false;
  return scopes.every((s) => tokens.granted_scopes.includes(s));
}

/**
 * Get the list of granted scopes for a user.
 * Returns empty array if no tokens exist.
 */
export async function getGrantedScopes(userId: string): Promise<string[]> {
  const tokens = await getGoogleTokens(userId);
  return tokens?.granted_scopes ?? [];
}

/**
 * Revoke the user's Google OAuth token entirely via Google's revoke endpoint.
 * After revoking, deletes the token record from the database.
 */
export async function revokeAllScopes(userId: string): Promise<void> {
  const tokens = await getGoogleTokens(userId);
  if (!tokens) return;

  // Revoke at Google
  await fetch(`https://oauth2.googleapis.com/revoke?token=${encodeURIComponent(tokens.access_token)}`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
  });

  // Delete from database
  await deleteGoogleTokens(userId);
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
export async function removeScopes(userId: string, scopesToRemove: readonly string[]): Promise<void> {
  const tokens = await getGoogleTokens(userId);
  if (!tokens) return;

  const remaining = tokens.granted_scopes.filter((s) => !scopesToRemove.includes(s));

  if (remaining.length === 0) {
    // No scopes left — fully revoke
    await revokeAllScopes(userId);
    return;
  }

  // Update the stored scopes (token itself still works for all scopes)
  await dbAdmin.update(adminGoogleTokens).set({ grantedScopes: remaining }).where(eq(adminGoogleTokens.userId, userId));
}

/**
 * Revoke Google OAuth token using client credentials.
 * Used by server-side disconnect flows.
 */
export async function revokeGoogleToken(token: string): Promise<boolean> {
  const response = await fetch(`https://oauth2.googleapis.com/revoke?token=${encodeURIComponent(token)}`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
  });
  return response.ok;
}
