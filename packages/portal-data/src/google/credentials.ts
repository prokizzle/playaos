import { getVaultSecret, upsertVaultSecret } from "@playa-os/db";
import type { DbSchema } from "@playa-os/db/client";
import { dbAdmin } from "@playa-os/db/client";
import { adminGoogleTokens, orgGoogleConnections } from "@playa-os/db/schema";
import { eq } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";

type Db = PostgresJsDatabase<DbSchema>;

/**
 * Google token record shape. `access_token` + `refresh_token` are the secrets
 * (Vault-backed, ADR-053); `token_expires_at` + `granted_scopes` are non-secret
 * and stay in plaintext columns (the cron expiry-window filter + scope reads use
 * them directly).
 */
export interface GoogleTokenRecord {
  access_token: string;
  refresh_token: string;
  token_expires_at: string;
  granted_scopes: string[];
}

/** The row fields resolveGoogleTokens needs — a superset of the two token tables. */
interface GoogleTokenRow {
  credentialsVaultId: string | null;
  accessToken: string;
  refreshToken: string;
  tokenExpiresAt: string;
  grantedScopes: string[];
}

/**
 * Resolve a Google token row (ADR-053): read the encrypted `{access_token,
 * refresh_token}` blob from Supabase Vault by `credentialsVaultId`, else fall
 * back to the legacy plaintext columns (transitional, until the backfill runs).
 * `token_expires_at` + `granted_scopes` always come from the row columns.
 */
export async function resolveGoogleTokens(row: GoogleTokenRow, opts: { db?: Db } = {}): Promise<GoogleTokenRecord> {
  let accessToken = row.accessToken;
  let refreshToken = row.refreshToken;
  if (row.credentialsVaultId) {
    const secret = await getVaultSecret(row.credentialsVaultId, opts.db ? { db: opts.db } : {});
    // A migrated row's Vault secret is written atomically with credentialsVaultId,
    // so a set id + missing secret is a genuine anomaly. Fail loudly rather than
    // returning blank tokens — blanks would trip the refresh path into deleting a
    // recoverable connection. (getVaultSecret already throws on a retrieval error;
    // null means the secret row is absent.)
    if (!secret) {
      throw new Error(`Google token Vault secret ${row.credentialsVaultId} is missing (ADR-053)`);
    }
    accessToken = typeof secret.access_token === "string" ? secret.access_token : "";
    refreshToken = typeof secret.refresh_token === "string" ? secret.refresh_token : "";
  }
  return {
    access_token: accessToken,
    refresh_token: refreshToken,
    token_expires_at: row.tokenExpiresAt,
    granted_scopes: row.grantedScopes,
  };
}

/**
 * Order-insensitive scope-list equality for the CAS check. null/undefined on
 * the row side (column default) is treated as the empty list.
 */
function scopesMatch(rowScopes: string[] | null | undefined, expected: string[] | undefined): boolean {
  if (expected === undefined) return true;
  const a = [...(rowScopes ?? [])].sort();
  const b = [...expected].sort();
  return a.length === b.length && a.every((s, i) => s === b[i]);
}

interface SaveTokensInput {
  accessToken: string;
  /** Pass "" when Google omits a refresh token — the existing one is preserved. */
  refreshToken: string;
  tokenExpiresAt: string;
  grantedScopes: string[];
  /**
   * Snapshot of grantedScopes the caller refreshed for. Honored independently
   * of expectedTokenExpiresAt: when set, the CAS also skips the write when
   * scopes changed since the snapshot — removeScopes updates grantedScopes
   * without touching tokenExpiresAt, so an expiry-only CAS would resurrect
   * revoked scopes.
   */
  expectedGrantedScopes?: string[];
}

/**
 * The read-modify-write core (ADR-053). Reads the existing refresh token (from
 * Vault when already migrated, else the plaintext column), keeps it when the
 * incoming one is empty, writes `{access_token, refresh_token}` to Vault, and
 * upserts the row (clearing the plaintext secret columns). The read + write run
 * in one transaction so a refresh that omits the refresh token can never blank
 * the stored one, and concurrent connects can't clobber a fresh token.
 *
 * Pass `expectedTokenExpiresAt` for an atomic compare-and-swap: under the row
 * lock, skip the write (return false) when expiry no longer matches the snapshot
 * the caller refreshed for — e.g. a concurrent reconnect already updated it.
 */
export async function saveAdminGoogleTokens(
  input: SaveTokensInput & { userId: string; orgId: string; expectedTokenExpiresAt?: string },
): Promise<boolean> {
  return await dbAdmin.transaction(async (tx) => {
    const [existing] = await tx
      .select({
        id: adminGoogleTokens.id,
        credentialsVaultId: adminGoogleTokens.credentialsVaultId,
        refreshToken: adminGoogleTokens.refreshToken,
        tokenExpiresAt: adminGoogleTokens.tokenExpiresAt,
        grantedScopes: adminGoogleTokens.grantedScopes,
      })
      .from(adminGoogleTokens)
      .where(eq(adminGoogleTokens.userId, input.userId))
      .for("update")
      .limit(1);

    if (
      (!existing ||
        (input.expectedTokenExpiresAt !== undefined && existing.tokenExpiresAt !== input.expectedTokenExpiresAt) ||
        (input.expectedGrantedScopes !== undefined &&
          !scopesMatch(existing.grantedScopes, input.expectedGrantedScopes))) &&
      (input.expectedTokenExpiresAt !== undefined || input.expectedGrantedScopes !== undefined)
    ) {
      return false;
    }

    const refreshToken = await mergeRefreshToken(input.refreshToken, existing, tx);
    const credentialsVaultId = await upsertVaultSecret(
      { access_token: input.accessToken, refresh_token: refreshToken },
      { existingId: existing?.credentialsVaultId, db: tx },
    );
    const now = new Date().toISOString();

    if (existing) {
      await tx
        .update(adminGoogleTokens)
        .set({
          orgId: input.orgId,
          credentialsVaultId,
          accessToken: "",
          refreshToken: "",
          tokenExpiresAt: input.tokenExpiresAt,
          grantedScopes: input.grantedScopes,
          updatedAt: now,
        })
        .where(eq(adminGoogleTokens.id, existing.id));
    } else {
      await tx.insert(adminGoogleTokens).values({
        orgId: input.orgId,
        userId: input.userId,
        credentialsVaultId,
        accessToken: "",
        refreshToken: "",
        tokenExpiresAt: input.tokenExpiresAt,
        grantedScopes: input.grantedScopes,
      });
    }
    return true;
  });
}

/** Org camp-calendar variant. Preserves calendar_id/name (untouched on update). */
export async function saveOrgGoogleConnection(
  input: SaveTokensInput & { orgId: string; connectedByUserId: string | null },
): Promise<void> {
  await dbAdmin.transaction(async (tx) => {
    const [existing] = await tx
      .select({
        id: orgGoogleConnections.id,
        credentialsVaultId: orgGoogleConnections.credentialsVaultId,
        refreshToken: orgGoogleConnections.refreshToken,
      })
      .from(orgGoogleConnections)
      .where(eq(orgGoogleConnections.orgId, input.orgId))
      .for("update")
      .limit(1);

    const refreshToken = await mergeRefreshToken(input.refreshToken, existing, tx);
    const credentialsVaultId = await upsertVaultSecret(
      { access_token: input.accessToken, refresh_token: refreshToken },
      { existingId: existing?.credentialsVaultId, db: tx },
    );
    const now = new Date().toISOString();

    if (existing) {
      await tx
        .update(orgGoogleConnections)
        .set({
          credentialsVaultId,
          accessToken: "",
          refreshToken: "",
          tokenExpiresAt: input.tokenExpiresAt,
          grantedScopes: input.grantedScopes,
          connectedByUserId: input.connectedByUserId,
          updatedAt: now,
        })
        .where(eq(orgGoogleConnections.id, existing.id));
    } else {
      await tx.insert(orgGoogleConnections).values({
        orgId: input.orgId,
        credentialsVaultId,
        accessToken: "",
        refreshToken: "",
        tokenExpiresAt: input.tokenExpiresAt,
        grantedScopes: input.grantedScopes,
        connectedByUserId: input.connectedByUserId,
      });
    }
  });
}

/**
 * Resolve the refresh token to persist: keep the incoming one when non-empty,
 * otherwise carry forward the existing token (from Vault if already migrated,
 * else the plaintext column). Empty incoming + no existing → "".
 */
async function mergeRefreshToken(
  incoming: string,
  existing: { credentialsVaultId: string | null; refreshToken: string } | undefined,
  tx: Db,
): Promise<string> {
  if (incoming) return incoming;
  if (!existing) return "";
  if (existing.credentialsVaultId) {
    const secret = await getVaultSecret(existing.credentialsVaultId, { db: tx });
    // Anomaly (see resolveGoogleTokens): a migrated row with no secret. Throw
    // rather than silently blank the refresh token we were asked to preserve.
    if (!secret) {
      throw new Error(`Google token Vault secret ${existing.credentialsVaultId} is missing (ADR-053)`);
    }
    return typeof secret.refresh_token === "string" ? secret.refresh_token : "";
  }
  return existing.refreshToken;
}
