/**
 * PLA-927 / ADR-053 Slice 3 — one-shot backfill: move existing Google OAuth
 * tokens (access_token + refresh_token) into Supabase Vault for both
 * admin_google_tokens and org_google_connections.
 *
 * Idempotent + concurrency-safe. Google tokens are stored plaintext today (never
 * env-encrypted), so no decryption step is needed. Run once, manually, AFTER the
 * code that writes to Vault + reads with the transitional fallback is deployed,
 * and BEFORE the follow-up PR that removes the fallback and drops the legacy
 * columns. It is safe to run while the app is live: each row is re-read under a
 * FOR UPDATE lock inside its transaction and skipped if the app has already
 * migrated it (credentials_vault_id set), so a concurrent app write can't be
 * clobbered and stale token values can't be re-encrypted over fresher ones.
 *
 * IMPORTANT: token_expires_at + granted_scopes stay in plaintext columns (not
 * secrets; the cron expiry-window filter + scope reads use them). Do NOT clear
 * them — only access_token / refresh_token move to Vault.
 *
 * Environment:
 *   - DATABASE_URL — required (privileged role; writes Vault + updates rows).
 *
 *   pnpm tsx scripts/backfill-google-vault.ts
 */
import { adminGoogleTokens, dbAdmin, orgGoogleConnections, upsertVaultSecret } from "@playa-os/db";
import { eq } from "drizzle-orm";

type Status = "migrated" | "alreadyVault" | "empty";

interface Counts {
  migrated: number;
  alreadyVault: number;
  empty: number;
  total: number;
}

async function backfillAdmin(): Promise<Counts> {
  const ids = await dbAdmin.query.adminGoogleTokens.findMany({ columns: { id: true } });
  const c: Counts = { migrated: 0, alreadyVault: 0, empty: 0, total: ids.length };
  for (const { id } of ids) {
    const status = await dbAdmin.transaction(async (tx): Promise<Status> => {
      const [row] = await tx
        .select({
          credentialsVaultId: adminGoogleTokens.credentialsVaultId,
          accessToken: adminGoogleTokens.accessToken,
          refreshToken: adminGoogleTokens.refreshToken,
        })
        .from(adminGoogleTokens)
        .where(eq(adminGoogleTokens.id, id))
        .for("update")
        .limit(1);
      // Re-read under the row lock: the app may have migrated this row (set
      // credentials_vault_id + its own Vault secret) between enumeration and now.
      if (!row || row.credentialsVaultId) return "alreadyVault";
      const accessToken = row.accessToken ?? "";
      const refreshToken = row.refreshToken ?? "";
      if (!accessToken && !refreshToken) return "empty";
      const credentialsVaultId = await upsertVaultSecret(
        { access_token: accessToken, refresh_token: refreshToken },
        { db: tx },
      );
      await tx
        .update(adminGoogleTokens)
        .set({ credentialsVaultId, accessToken: "", refreshToken: "" })
        .where(eq(adminGoogleTokens.id, id));
      return "migrated";
    });
    c[status]++;
  }
  return c;
}

async function backfillOrg(): Promise<Counts> {
  const ids = await dbAdmin.query.orgGoogleConnections.findMany({ columns: { id: true } });
  const c: Counts = { migrated: 0, alreadyVault: 0, empty: 0, total: ids.length };
  for (const { id } of ids) {
    const status = await dbAdmin.transaction(async (tx): Promise<Status> => {
      const [row] = await tx
        .select({
          credentialsVaultId: orgGoogleConnections.credentialsVaultId,
          accessToken: orgGoogleConnections.accessToken,
          refreshToken: orgGoogleConnections.refreshToken,
        })
        .from(orgGoogleConnections)
        .where(eq(orgGoogleConnections.id, id))
        .for("update")
        .limit(1);
      if (!row || row.credentialsVaultId) return "alreadyVault";
      const accessToken = row.accessToken ?? "";
      const refreshToken = row.refreshToken ?? "";
      if (!accessToken && !refreshToken) return "empty";
      const credentialsVaultId = await upsertVaultSecret(
        { access_token: accessToken, refresh_token: refreshToken },
        { db: tx },
      );
      await tx
        .update(orgGoogleConnections)
        .set({ credentialsVaultId, accessToken: "", refreshToken: "" })
        .where(eq(orgGoogleConnections.id, id));
      return "migrated";
    });
    c[status]++;
  }
  return c;
}

async function main(): Promise<void> {
  const admin = await backfillAdmin();
  const org = await backfillOrg();
  process.stdout.write(
    `google backfill complete:\n` +
      `  admin_google_tokens:    migrated=${admin.migrated} alreadyVault=${admin.alreadyVault} empty=${admin.empty} total=${admin.total}\n` +
      `  org_google_connections: migrated=${org.migrated} alreadyVault=${org.alreadyVault} empty=${org.empty} total=${org.total}\n`,
  );
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    process.stderr.write(`${err instanceof Error ? err.stack : String(err)}\n`);
    process.exit(1);
  });
