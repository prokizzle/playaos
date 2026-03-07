// Centralized Google OAuth token management
// Reads/writes from admin_google_tokens table (decoupled from interviewers)

import { addMinutes, parseISO } from "date-fns";
import { eq } from "drizzle-orm";

import { getDefaultOrgId } from "@/lib/auth/clerk";
import { db } from "@/lib/drizzle";
import { adminGoogleTokens } from "@/lib/drizzle/schema/schema";
import { logError } from "@/lib/errors/logger";

import { refreshAccessToken } from "./config";
import { GoogleAuthError } from "./errors";

export interface GoogleTokenRecord {
  access_token: string;
  refresh_token: string;
  token_expires_at: string;
  granted_scopes: string[];
}

/**
 * Fetch Google OAuth tokens for a user.
 * Returns null if no tokens exist (user hasn't connected Google).
 */
export async function getGoogleTokens(userId: string): Promise<GoogleTokenRecord | null> {
  const row = await db.query.adminGoogleTokens.findFirst({
    where: eq(adminGoogleTokens.userId, userId),
    columns: {
      accessToken: true,
      refreshToken: true,
      tokenExpiresAt: true,
      grantedScopes: true,
    },
  });

  if (!row) return null;

  return {
    access_token: row.accessToken,
    refresh_token: row.refreshToken,
    token_expires_at: row.tokenExpiresAt,
    granted_scopes: row.grantedScopes,
  };
}

/**
 * Check if a user has Google OAuth tokens (i.e., has connected Google).
 */
export async function hasGoogleTokens(userId: string): Promise<boolean> {
  const row = await db.query.adminGoogleTokens.findFirst({
    where: eq(adminGoogleTokens.userId, userId),
    columns: { userId: true },
  });

  return !!row;
}

/**
 * Upsert Google OAuth tokens for a user.
 * Used by the OAuth callback after exchanging an authorization code.
 */
export async function upsertGoogleTokens(
  userId: string,
  tokens: {
    access_token: string;
    refresh_token: string;
    token_expires_at: Date;
    granted_scopes: string[];
  },
): Promise<void> {
  const orgId = await getDefaultOrgId();
  await db
    .insert(adminGoogleTokens)
    .values({
      orgId,
      userId,
      accessToken: tokens.access_token,
      refreshToken: tokens.refresh_token,
      tokenExpiresAt: tokens.token_expires_at.toISOString(),
      grantedScopes: tokens.granted_scopes,
    })
    .onConflictDoUpdate({
      target: adminGoogleTokens.userId,
      set: {
        accessToken: tokens.access_token,
        refreshToken: tokens.refresh_token,
        tokenExpiresAt: tokens.token_expires_at.toISOString(),
        grantedScopes: tokens.granted_scopes,
      },
    });
}

/**
 * Delete Google OAuth tokens for a user (disconnect).
 */
export async function deleteGoogleTokens(userId: string): Promise<void> {
  await db.delete(adminGoogleTokens).where(eq(adminGoogleTokens.userId, userId));
}

/**
 * Get a valid access token, refreshing if expired.
 * This is the main entry point for any code that needs to call Google APIs.
 * Throws if no tokens exist. If refresh token is revoked (INVALID_GRANT),
 * stale tokens are deleted and a GoogleAuthError is thrown.
 */
export async function getValidGoogleAccessToken(userId: string): Promise<string> {
  const tokens = await getGoogleTokens(userId);

  if (!tokens) {
    throw new GoogleAuthError("User has not connected Google", "NOT_CONNECTED");
  }

  // Check if token is expired (with 5 minute buffer)
  const expiresAt = parseISO(tokens.token_expires_at);
  const isExpired = expiresAt < addMinutes(new Date(), 5);

  if (isExpired) {
    try {
      const refreshed = await refreshAccessToken(tokens.refresh_token);
      const newExpiresAt = addMinutes(new Date(), Math.floor(refreshed.expires_in / 60) - 5);

      // Update stored tokens
      const updatePayload: Record<string, string> = {
        accessToken: refreshed.access_token,
        tokenExpiresAt: newExpiresAt.toISOString(),
      };
      if (refreshed.refresh_token) {
        updatePayload.refreshToken = refreshed.refresh_token;
      }
      await db.update(adminGoogleTokens).set(updatePayload).where(eq(adminGoogleTokens.userId, userId));

      return refreshed.access_token;
    } catch (err) {
      if (err instanceof GoogleAuthError && err.code === "INVALID_GRANT") {
        // Refresh token revoked — clean up stale tokens so UI shows disconnected
        logError(err, {
          action: "getValidGoogleAccessToken",
          extra: { detail: "Refresh token revoked, deleting stale tokens", userId },
        });
        await deleteGoogleTokens(userId);
      }
      throw err;
    }
  }

  return tokens.access_token;
}
