// Centralized Google OAuth token management
// Reads/writes admin_google_tokens + org_google_connections. Token secrets
// (access_token + refresh_token) are encrypted at rest in Supabase Vault
// (ADR-053); see ./credentials for the resolve + read-modify-write helpers.

import { dbAdmin } from "@playa-os/db/client";
import { adminGoogleTokens, orgGoogleConnections } from "@playa-os/db/schema";
import { logError } from "@playa-os/portal-infra/errors/logger";
import { addMinutes, parseISO } from "date-fns";
import { eq } from "drizzle-orm";

import { refreshAccessToken } from "./config";
import {
  type GoogleTokenRecord,
  resolveGoogleTokens,
  saveAdminGoogleTokens,
  saveOrgGoogleConnection,
} from "./credentials";
import { GoogleAuthError } from "./errors";

export type { GoogleTokenRecord } from "./credentials";

/**
 * Fetch Google OAuth tokens for a user.
 * Returns null if no tokens exist (user hasn't connected Google).
 */
export async function getGoogleTokens(userId: string): Promise<GoogleTokenRecord | null> {
  const row = await dbAdmin.query.adminGoogleTokens.findFirst({
    where: eq(adminGoogleTokens.userId, userId),
    columns: {
      credentialsVaultId: true,
      accessToken: true,
      refreshToken: true,
      tokenExpiresAt: true,
      grantedScopes: true,
    },
  });

  if (!row) return null;
  return resolveGoogleTokens(row);
}

/**
 * Check if a user has Google OAuth tokens (i.e., has connected Google).
 */
export async function hasGoogleTokens(userId: string): Promise<boolean> {
  const row = await dbAdmin.query.adminGoogleTokens.findFirst({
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
  await saveAdminGoogleTokens({
    userId,
    // Refresh `orgId` too — a user re-connecting under a different profile/org
    // would otherwise keep the stale tenant tag on the token row, breaking
    // org-scoped lookups and RLS.
    orgId,
    accessToken: tokens.access_token,
    refreshToken: tokens.refresh_token,
    tokenExpiresAt: tokens.token_expires_at.toISOString(),
    grantedScopes: tokens.granted_scopes,
  });
}

/**
 * Delete Google OAuth tokens for a user (disconnect). The BEFORE DELETE trigger
 * (ADR-053) purges the row's Vault secret.
 */
export async function deleteGoogleTokens(userId: string): Promise<void> {
  await dbAdmin.delete(adminGoogleTokens).where(eq(adminGoogleTokens.userId, userId));
}

/**
 * Get a valid access token, refreshing if expired.
 * This is the main entry point for any code that needs to call Google APIs.
 * Throws if no tokens exist. If refresh token is revoked (INVALID_GRANT),
 * stale tokens are deleted and a GoogleAuthError is thrown.
 */
export async function getValidGoogleAccessToken(userId: string): Promise<string> {
  const row = await dbAdmin.query.adminGoogleTokens.findFirst({
    where: eq(adminGoogleTokens.userId, userId),
    columns: {
      orgId: true,
      credentialsVaultId: true,
      accessToken: true,
      refreshToken: true,
      tokenExpiresAt: true,
      grantedScopes: true,
    },
  });

  if (!row) {
    throw new GoogleAuthError("User has not connected Google", "NOT_CONNECTED");
  }

  const tokens = await resolveGoogleTokens(row);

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

      // Google omits refresh_token on silent refresh — pass "" and the helper
      // preserves the stored one (never blanking a live credential).
      await saveAdminGoogleTokens({
        userId,
        orgId: row.orgId,
        accessToken: refreshed.access_token,
        refreshToken: refreshed.refresh_token ?? "",
        tokenExpiresAt: newExpiresAt.toISOString(),
        grantedScopes: tokens.granted_scopes,
      });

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

export interface OrgGoogleConnectionRecord extends GoogleTokenRecord {
  calendar_id: string | null;
  calendar_name: string | null;
}

/** Fetch the org camp-calendar Google tokens. Null if the org has not connected. */
export async function getOrgGoogleTokens(orgId: string): Promise<GoogleTokenRecord | null> {
  const row = await dbAdmin.query.orgGoogleConnections.findFirst({
    where: eq(orgGoogleConnections.orgId, orgId),
    columns: {
      credentialsVaultId: true,
      accessToken: true,
      refreshToken: true,
      tokenExpiresAt: true,
      grantedScopes: true,
    },
  });
  if (!row) return null;
  return resolveGoogleTokens(row);
}

/**
 * Fetch ONLY the org's chosen camp calendar — no token columns. Used by the
 * selection resolver so reading which calendar to use never pulls access/refresh
 * tokens or scopes into memory (narrows the blast radius for accidental
 * logging/serialization). Null if the org has not connected.
 */
export async function getOrgGoogleCalendar(
  orgId: string,
): Promise<{ calendarId: string | null; calendarName: string | null } | null> {
  const row = await dbAdmin.query.orgGoogleConnections.findFirst({
    where: eq(orgGoogleConnections.orgId, orgId),
    columns: { calendarId: true, calendarName: true },
  });
  if (!row) return null;
  return { calendarId: row.calendarId, calendarName: row.calendarName };
}

/** Fetch the full org connection incl. chosen calendar. Null if not connected. */
export async function getOrgGoogleConnection(orgId: string): Promise<OrgGoogleConnectionRecord | null> {
  const row = await dbAdmin.query.orgGoogleConnections.findFirst({
    where: eq(orgGoogleConnections.orgId, orgId),
    columns: {
      credentialsVaultId: true,
      accessToken: true,
      refreshToken: true,
      tokenExpiresAt: true,
      grantedScopes: true,
      calendarId: true,
      calendarName: true,
    },
  });
  if (!row) return null;
  const tokens = await resolveGoogleTokens(row);
  return {
    ...tokens,
    calendar_id: row.calendarId,
    calendar_name: row.calendarName,
  };
}

/** Upsert the org camp-calendar connection (one per org). Preserves calendar_id/name. */
export async function upsertOrgGoogleConnection(
  orgId: string,
  tokens: { access_token: string; refresh_token: string; token_expires_at: Date; granted_scopes: string[] },
  connectedByUserId: string | null,
): Promise<void> {
  // The caller passes "" for refresh_token on silent re-consent — saveOrgGoogleConnection
  // preserves the live token via a Vault read-modify-write (replacing the old
  // COALESCE(NULLIF(...)) conflict-set, which no longer works with a single opaque blob).
  await saveOrgGoogleConnection({
    orgId,
    accessToken: tokens.access_token,
    refreshToken: tokens.refresh_token,
    tokenExpiresAt: tokens.token_expires_at.toISOString(),
    grantedScopes: tokens.granted_scopes,
    connectedByUserId,
  });
}

/** Disconnect: delete the org connection row. The BEFORE DELETE trigger purges the Vault secret. */
export async function deleteOrgGoogleConnection(orgId: string): Promise<void> {
  await dbAdmin.delete(orgGoogleConnections).where(eq(orgGoogleConnections.orgId, orgId));
}

/**
 * Get a valid org access token, refreshing if expired. Throws NOT_CONNECTED if the org
 * has no connection. On INVALID_GRANT, deletes the stale connection so the UI shows
 * disconnected (spec §Error handling: mark disconnected, prompt re-connect).
 */
export async function getValidOrgGoogleAccessToken(orgId: string): Promise<string> {
  const row = await dbAdmin.query.orgGoogleConnections.findFirst({
    where: eq(orgGoogleConnections.orgId, orgId),
    columns: {
      credentialsVaultId: true,
      accessToken: true,
      refreshToken: true,
      tokenExpiresAt: true,
      grantedScopes: true,
      connectedByUserId: true,
    },
  });
  if (!row) {
    throw new GoogleAuthError("Org has not connected Google", "NOT_CONNECTED");
  }

  const tokens = await resolveGoogleTokens(row);
  const expiresAt = parseISO(tokens.token_expires_at);
  const isExpired = expiresAt < addMinutes(new Date(), 5);
  if (!isExpired) return tokens.access_token;

  try {
    const refreshed = await refreshAccessToken(tokens.refresh_token);
    const newExpiresAt = addMinutes(new Date(), Math.floor(refreshed.expires_in / 60));
    await saveOrgGoogleConnection({
      orgId,
      accessToken: refreshed.access_token,
      refreshToken: refreshed.refresh_token ?? "",
      tokenExpiresAt: newExpiresAt.toISOString(),
      grantedScopes: tokens.granted_scopes,
      connectedByUserId: row.connectedByUserId,
    });
    return refreshed.access_token;
  } catch (err) {
    if (err instanceof GoogleAuthError && err.code === "INVALID_GRANT") {
      logError(err, {
        action: "getValidOrgGoogleAccessToken",
        extra: { detail: "Refresh token revoked, deleting stale org connection", orgId },
      });
      await deleteOrgGoogleConnection(orgId);
    }
    throw err;
  }
}
