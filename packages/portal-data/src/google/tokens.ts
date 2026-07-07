// Centralized Google OAuth token management
// Reads/writes from admin_google_tokens table (decoupled from interviewers)

import { dbAdmin } from "@playa-os/db/client";
import { adminGoogleTokens, orgGoogleConnections } from "@playa-os/db/schema";
import { logError } from "@playa-os/portal-infra/errors/logger";
import { addMinutes, parseISO } from "date-fns";
import { eq, sql } from "drizzle-orm";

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
  const row = await dbAdmin.query.adminGoogleTokens.findFirst({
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
  const now = new Date().toISOString();
  await dbAdmin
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
  await dbAdmin.delete(adminGoogleTokens).where(eq(adminGoogleTokens.userId, userId));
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
      await dbAdmin.update(adminGoogleTokens).set(updatePayload).where(eq(adminGoogleTokens.userId, userId));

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
    columns: { accessToken: true, refreshToken: true, tokenExpiresAt: true, grantedScopes: true },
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
      accessToken: true,
      refreshToken: true,
      tokenExpiresAt: true,
      grantedScopes: true,
      calendarId: true,
      calendarName: true,
    },
  });
  if (!row) return null;
  return {
    access_token: row.accessToken,
    refresh_token: row.refreshToken,
    token_expires_at: row.tokenExpiresAt,
    granted_scopes: row.grantedScopes,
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
  const now = new Date().toISOString();
  await dbAdmin
    .insert(orgGoogleConnections)
    .values({
      orgId,
      accessToken: tokens.access_token,
      refreshToken: tokens.refresh_token,
      tokenExpiresAt: tokens.token_expires_at.toISOString(),
      grantedScopes: tokens.granted_scopes,
      connectedByUserId,
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: orgGoogleConnections.orgId,
      set: {
        accessToken: tokens.access_token,
        // Preserve the live refresh token atomically: Google omits a refresh_token on
        // silent re-consent, so callers pass "" in that case. NULLIF('','') → NULL, and
        // COALESCE then falls back to the existing column value. Doing this in the
        // conflict-set (not app-level read-modify-write) closes the clobber race where two
        // concurrent connects could overwrite a fresh token with a stale one.
        refreshToken: sql`COALESCE(NULLIF(EXCLUDED.refresh_token, ''), ${orgGoogleConnections.refreshToken})`,
        tokenExpiresAt: tokens.token_expires_at.toISOString(),
        grantedScopes: tokens.granted_scopes,
        connectedByUserId,
        updatedAt: now,
      },
    });
}

/** Disconnect: delete the org connection row. */
export async function deleteOrgGoogleConnection(orgId: string): Promise<void> {
  await dbAdmin.delete(orgGoogleConnections).where(eq(orgGoogleConnections.orgId, orgId));
}

/**
 * Get a valid org access token, refreshing if expired. Throws NOT_CONNECTED if the org
 * has no connection. On INVALID_GRANT, deletes the stale connection so the UI shows
 * disconnected (spec §Error handling: mark disconnected, prompt re-connect).
 */
export async function getValidOrgGoogleAccessToken(orgId: string): Promise<string> {
  const tokens = await getOrgGoogleTokens(orgId);
  if (!tokens) {
    throw new GoogleAuthError("Org has not connected Google", "NOT_CONNECTED");
  }

  const expiresAt = parseISO(tokens.token_expires_at);
  const isExpired = expiresAt < addMinutes(new Date(), 5);
  if (!isExpired) return tokens.access_token;

  try {
    const refreshed = await refreshAccessToken(tokens.refresh_token);
    const newExpiresAt = addMinutes(new Date(), Math.floor(refreshed.expires_in / 60));
    const updatePayload: { accessToken: string; tokenExpiresAt: string; updatedAt: string; refreshToken?: string } = {
      accessToken: refreshed.access_token,
      tokenExpiresAt: newExpiresAt.toISOString(),
      updatedAt: new Date().toISOString(),
    };
    if (refreshed.refresh_token) {
      updatePayload.refreshToken = refreshed.refresh_token;
    }
    await dbAdmin.update(orgGoogleConnections).set(updatePayload).where(eq(orgGoogleConnections.orgId, orgId));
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
