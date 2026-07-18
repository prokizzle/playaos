/**
 * PLA-927 / ADR-053 Slice 2 — one-shot backfill: move existing
 * `givebutter_integrations` secrets (api_key + webhook_secret) into Supabase Vault.
 *
 * Idempotent. Givebutter secrets are stored plaintext today (never env-encrypted),
 * so no decryption step is needed. Run once, manually, AFTER the code that writes
 * to Vault + reads with the transitional fallback is deployed, and BEFORE the
 * follow-up PR that removes the fallback and drops the legacy columns.
 *
 * Environment:
 *   - DATABASE_URL — required (privileged role; writes Vault + updates rows).
 *
 *   pnpm tsx scripts/backfill-givebutter-vault.ts
 */
import { dbAdmin, givebutterIntegrations, upsertVaultSecret } from "@playa-os/db";
import { eq } from "drizzle-orm";

async function main(): Promise<void> {
  const rows = await dbAdmin.query.givebutterIntegrations.findMany();
  let migrated = 0;
  let alreadyVault = 0;
  let empty = 0;

  for (const row of rows) {
    if (row.credentialsVaultId) {
      alreadyVault++;
      continue;
    }

    const apiKey = row.apiKey ?? "";
    const webhookSecret = row.webhookSecret ?? "";
    if (!apiKey && !webhookSecret) {
      empty++;
      continue;
    }

    // Atomic: create the Vault secret + point the row at it in one transaction so
    // a failed update can't orphan the new secret. Clear the legacy columns.
    await dbAdmin.transaction(async (tx) => {
      const credentialsVaultId = await upsertVaultSecret({ apiKey, webhookSecret }, { db: tx });
      await tx
        .update(givebutterIntegrations)
        .set({ credentialsVaultId, apiKey: "", webhookSecret: "" })
        .where(eq(givebutterIntegrations.id, row.id));
    });
    migrated++;
  }

  process.stdout.write(
    `givebutter backfill complete: migrated=${migrated} alreadyVault=${alreadyVault} empty=${empty} total=${rows.length}\n`,
  );
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    process.stderr.write(`${err instanceof Error ? err.stack : String(err)}\n`);
    process.exit(1);
  });
