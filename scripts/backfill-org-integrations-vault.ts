/**
 * PLA-927 / ADR-053 — one-shot backfill: move existing `org_integrations`
 * credentials into Supabase Vault.
 *
 * Idempotent + format-detecting. Run once, manually, AFTER the code that writes
 * to Vault + reads with the transitional fallback is deployed, and BEFORE the
 * follow-up PR that removes the fallback and drops the legacy `credentials`
 * column.
 *
 * Environment:
 *   - DATABASE_URL — required (privileged role; writes Vault + updates rows).
 *   - INTEGRATION_ENCRYPTION_KEY — required IF any rows still hold legacy
 *     env-key-encrypted credential blobs (needed to decrypt them before
 *     re-encrypting into Vault). Not needed if all legacy rows are raw plaintext.
 *
 * Exits non-zero if any row fails to decrypt, so operators don't remove the
 * reader fallback while integrations remain in legacy format.
 *
 *   pnpm tsx scripts/backfill-org-integrations-vault.ts
 */
import { dbAdmin, orgIntegrations, upsertVaultSecret } from "@playa-os/db";
import { decryptCredentials } from "@playa-os/portal-infra/crypto/integration";
import { eq } from "drizzle-orm";

async function main(): Promise<void> {
  const rows = await dbAdmin.query.orgIntegrations.findMany();
  let migrated = 0;
  let alreadyVault = 0;
  let empty = 0;
  let decryptFailed = 0;
  const failedIds: string[] = [];

  for (const row of rows) {
    if (row.credentialsVaultId) {
      alreadyVault++;
      continue;
    }

    // Resolve the row's current credentials: legacy env-key blob (string) → decrypt;
    // raw plaintext object → use as-is; anything empty → nothing to migrate.
    const raw: unknown = row.credentials;
    let creds: Record<string, unknown> | null = null;
    if (typeof raw === "string") {
      try {
        creds = decryptCredentials(raw);
      } catch {
        decryptFailed++;
        failedIds.push(row.id);
        process.stderr.write(`decrypt failed for org_integrations.id=${row.id}\n`);
        continue;
      }
    } else if (raw && typeof raw === "object" && !Array.isArray(raw) && Object.keys(raw as object).length > 0) {
      creds = raw as Record<string, unknown>;
    }

    if (!creds || Object.keys(creds).length === 0) {
      empty++;
      continue;
    }

    // Atomic: create the Vault secret + point the row at it in one transaction
    // so a failed update can't orphan the new secret.
    await dbAdmin.transaction(async (tx) => {
      const credentialsVaultId = await upsertVaultSecret(creds, { db: tx });
      await tx
        .update(orgIntegrations)
        .set({ credentialsVaultId, credentials: {} })
        .where(eq(orgIntegrations.id, row.id));
    });
    migrated++;
  }

  process.stdout.write(
    `backfill complete: migrated=${migrated} alreadyVault=${alreadyVault} empty=${empty} decryptFailed=${decryptFailed} total=${rows.length}\n`,
  );

  if (decryptFailed > 0) {
    process.stderr.write(
      `FAILED: ${decryptFailed} row(s) could not be decrypted (${failedIds.join(", ")}). ` +
        "Resolve these before removing the reader fallback.\n",
    );
    process.exit(1);
  }
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    process.stderr.write(`${err instanceof Error ? err.stack : String(err)}\n`);
    process.exit(1);
  });
