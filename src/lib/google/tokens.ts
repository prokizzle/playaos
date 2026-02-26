// Centralized Google OAuth token management
// Reads/writes from admin_google_tokens table (decoupled from interviewers)

import type { SupabaseClient } from "@supabase/supabase-js";
import { addMinutes, parseISO } from "date-fns";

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
export async function getGoogleTokens(supabase: SupabaseClient, userId: string): Promise<GoogleTokenRecord | null> {
  const { data } = await supabase
    .from("admin_google_tokens")
    .select("access_token, refresh_token, token_expires_at, granted_scopes")
    .eq("user_id", userId)
    .single();

  return data as GoogleTokenRecord | null;
}

/**
 * Check if a user has Google OAuth tokens (i.e., has connected Google).
 */
export async function hasGoogleTokens(supabase: SupabaseClient, userId: string): Promise<boolean> {
  const { data } = await supabase.from("admin_google_tokens").select("user_id").eq("user_id", userId).single();

  return !!data;
}

/**
 * Upsert Google OAuth tokens for a user.
 * Used by the OAuth callback after exchanging an authorization code.
 */
export async function upsertGoogleTokens(
  supabase: SupabaseClient,
  userId: string,
  tokens: {
    access_token: string;
    refresh_token: string;
    token_expires_at: Date;
    granted_scopes: string[];
  },
): Promise<void> {
  const { error } = await supabase.from("admin_google_tokens").upsert(
    {
      user_id: userId,
      access_token: tokens.access_token,
      refresh_token: tokens.refresh_token,
      token_expires_at: tokens.token_expires_at.toISOString(),
      granted_scopes: tokens.granted_scopes,
    },
    { onConflict: "user_id" },
  );

  if (error) throw error;
}

/**
 * Delete Google OAuth tokens for a user (disconnect).
 */
export async function deleteGoogleTokens(supabase: SupabaseClient, userId: string): Promise<void> {
  const { error } = await supabase.from("admin_google_tokens").delete().eq("user_id", userId);

  if (error) throw error;
}

/**
 * Get a valid access token, refreshing if expired.
 * This is the main entry point for any code that needs to call Google APIs.
 * Throws if no tokens exist. If refresh token is revoked (INVALID_GRANT),
 * stale tokens are deleted and a GoogleAuthError is thrown.
 */
export async function getValidGoogleAccessToken(supabase: SupabaseClient, userId: string): Promise<string> {
  const tokens = await getGoogleTokens(supabase, userId);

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
        access_token: refreshed.access_token,
        token_expires_at: newExpiresAt.toISOString(),
      };
      if (refreshed.refresh_token) {
        updatePayload.refresh_token = refreshed.refresh_token;
      }
      const { error: persistError } = await supabase
        .from("admin_google_tokens")
        .update(updatePayload)
        .eq("user_id", userId);

      if (persistError) {
        logError(persistError, {
          action: "getValidGoogleAccessToken",
          extra: { detail: "Failed to persist refreshed token", userId },
        });
      }

      return refreshed.access_token;
    } catch (err) {
      if (err instanceof GoogleAuthError && err.code === "INVALID_GRANT") {
        // Refresh token revoked — clean up stale tokens so UI shows disconnected
        logError(err, {
          action: "getValidGoogleAccessToken",
          extra: { detail: "Refresh token revoked, deleting stale tokens", userId },
        });
        await deleteGoogleTokens(supabase, userId);
      }
      throw err;
    }
  }

  return tokens.access_token;
}
