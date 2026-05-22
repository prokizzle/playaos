// Centralized Google OAuth token management
// Reads/writes from admin_google_tokens table (decoupled from interviewers)

import { db } from "@playa-os/db/client";
import { adminGoogleTokens } from "@playa-os/db/schema";
import { logError } from "@playa-os/portal-infra/errors/logger";
import { addMinutes, parseISO } from "date-fns";
import { eq } from "drizzle-orm";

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
 * Upsert Google OAuth tokens for a user. Caller MUST pass orgId — this used
 * to fall back to `getDefaultOrgId()`, which is now disallowed in tenant
 * paths (V9). The OAuth callback already has the user's org context.
 */
export async function upsertGoogleTokens(
  userId: string,
  tokens: {
    access_token: string;
    refresh_token: string;
    token_expires_at: Date;
    granted_scopes: string[];
  },
  orgId: string,
): Promise<void> {
  const now = new Date().toISOString();
  await db
    .insert(adminGoogleTokens)
    .values({
      orgId,
      userId,
      accessToken: tokens.access_token,
      refreshToken: tokens.refresh_token,
      tokenExpiresAt: tokens.token_expires_at.toISOString(),
      grantedScopes: tokens.granted_scopes,
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: adminGoogleTokens.userId,
      set: {
        // Refresh `orgId` too — a user re-connecting under a different
        // profile/org would otherwise keep the stale tenant tag on the
        // token row, breaking org-scoped lookups and RLS.
        orgId,
        accessToken: tokens.access_token,
        refreshToken: tokens.refresh_token,
        tokenExpiresAt: tokens.token_expires_at.toISOString(),
        grantedScopes: tokens.granted_scopes,
        updatedAt: now,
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
      // Store the true Google-returned expiry — the 5-minute pre-expiry
      // refresh check already lives on the read side (see addMinutes(now,5)
      // above). Double-buffering here forced refresh churn 10 minutes early.
      const newExpiresAt = addMinutes(new Date(), Math.floor(refreshed.expires_in / 60));

      const updatePayload: Record<string, string> = {
        accessToken: refreshed.access_token,
        tokenExpiresAt: newExpiresAt.toISOString(),
        updatedAt: new Date().toISOString(),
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
