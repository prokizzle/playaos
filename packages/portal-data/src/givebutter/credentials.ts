import { deleteVaultSecret, getVaultSecret, upsertVaultSecret } from "@playa-os/db";
import type { DbSchema } from "@playa-os/db/client";
import { dbAdmin } from "@playa-os/db/client";
import { givebutterIntegrations } from "@playa-os/db/schema";
import { eq } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";

type Db = PostgresJsDatabase<DbSchema>;

/**
 * What a secrets read needs: the global client or a caller's transaction. A writer inside a
 * transaction passes its `tx`, so the lookup does not check out a second pooled connection
 * (context/knowledge/anti-patterns/global-client-inside-transaction.md).
 */
export type GivebutterSecretsReader = Pick<Db, "query" | "execute">;

export interface GivebutterSecrets {
  apiKey: string;
  webhookSecret: string;
}

/**
 * Resolve a Givebutter integration row's secrets (ADR-053). Preferred path reads
 * the encrypted `{apiKey, webhookSecret}` blob from Supabase Vault by
 * `credentialsVaultId`. Transitional fallback for rows not yet backfilled: the
 * legacy plaintext columns. The fallback is removed in a follow-up once the
 * backfill completes.
 */
export async function resolveGivebutterSecrets(
  row: { credentialsVaultId: string | null; apiKey: string; webhookSecret: string },
  opts: { db?: GivebutterSecretsReader } = {},
): Promise<GivebutterSecrets> {
  if (row.credentialsVaultId) {
    const secret = await getVaultSecret(row.credentialsVaultId, opts.db ? { db: opts.db } : {});
    if (secret) {
      return {
        apiKey: typeof secret.apiKey === "string" ? secret.apiKey : "",
        webhookSecret: typeof secret.webhookSecret === "string" ? secret.webhookSecret : "",
      };
    }
  }
  return { apiKey: row.apiKey, webhookSecret: row.webhookSecret };
}

/**
 * Fetch + resolve an org's active Givebutter secrets. Returns `null` when there
 * is no integration row or it is inactive.
 */
export async function getGivebutterSecrets(
  orgId: string,
  opts: { db?: GivebutterSecretsReader } = {},
): Promise<GivebutterSecrets | null> {
  const db = opts.db ?? dbAdmin;
  const row = await db.query.givebutterIntegrations.findFirst({
    where: eq(givebutterIntegrations.orgId, orgId),
    columns: { credentialsVaultId: true, apiKey: true, webhookSecret: true, isActive: true },
  });
  if (!row?.isActive) return null;
  return resolveGivebutterSecrets(row, opts);
}

/**
 * Atomically persist a Givebutter integration's secrets to Vault and upsert its
 * row (ADR-053). The `{apiKey, webhookSecret}` blob is written to Vault (reusing
 * the existing secret id on update); the plaintext columns are cleared to "".
 * Non-secret fields (widgetAccountId, webhookId) stay as plain columns. The
 * Vault write + row upsert run in one transaction so a failed write can't orphan
 * a newly-created secret.
 */
export async function saveGivebutterCredentials(input: {
  orgId: string;
  apiKey: string;
  webhookSecret: string;
  widgetAccountId: string | null;
  webhookId: string | null;
}): Promise<void> {
  await dbAdmin.transaction(async (tx) => {
    const [existing] = await tx
      .select({ id: givebutterIntegrations.id, credentialsVaultId: givebutterIntegrations.credentialsVaultId })
      .from(givebutterIntegrations)
      .where(eq(givebutterIntegrations.orgId, input.orgId))
      .limit(1);

    const credentialsVaultId = await upsertVaultSecret(
      { apiKey: input.apiKey, webhookSecret: input.webhookSecret },
      { existingId: existing?.credentialsVaultId, db: tx },
    );
    const now = new Date().toISOString();

    if (existing) {
      await tx
        .update(givebutterIntegrations)
        .set({
          credentialsVaultId,
          apiKey: "",
          webhookSecret: "",
          widgetAccountId: input.widgetAccountId,
          webhookId: input.webhookId,
          isActive: true,
          updatedAt: now,
        })
        .where(eq(givebutterIntegrations.id, existing.id));
    } else {
      await tx.insert(givebutterIntegrations).values({
        orgId: input.orgId,
        credentialsVaultId,
        apiKey: "",
        webhookSecret: "",
        widgetAccountId: input.widgetAccountId,
        webhookId: input.webhookId,
        isActive: true,
      });
    }
  });
}

/**
 * Remove an org's Givebutter integration and purge its Vault secret (ADR-053).
 * Row delete + secret purge run in one transaction so a disconnect can't leave
 * an orphaned Vault secret.
 */
export async function disconnectGivebutterCredentials(orgId: string): Promise<void> {
  await dbAdmin.transaction(async (tx) => {
    const [row] = await tx
      .select({ credentialsVaultId: givebutterIntegrations.credentialsVaultId })
      .from(givebutterIntegrations)
      .where(eq(givebutterIntegrations.orgId, orgId))
      .limit(1);
    await tx.delete(givebutterIntegrations).where(eq(givebutterIntegrations.orgId, orgId));
    if (row?.credentialsVaultId) await deleteVaultSecret(row.credentialsVaultId, { db: tx });
  });
}
