import { and, eq, isNull, sql } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";

import { type DbSchema, dbAdmin } from "./client";
import { orgIntegrations } from "./schema/schema";

/**
 * Anything that can run raw SQL — `dbAdmin` or a transaction handle. Vault
 * read/write functions require the privileged (service-role) connection, so
 * callers must pass `dbAdmin` or a `dbAdmin.transaction` tx, never `dbRls`
 * (the restricted role cannot read `vault.decrypted_secrets`). See ADR-053.
 */
type VaultExecutor = Pick<PostgresJsDatabase<DbSchema>, "execute">;

/**
 * Store integration credentials in Supabase Vault (encrypted at rest under a
 * Supabase-managed key) and return the secret's UUID. Pass `existingId` to
 * update the secret in place (reusing the same UUID). ADR-053.
 */
export async function upsertVaultSecret(
  payload: Record<string, unknown>,
  opts: { existingId?: string | null; db?: VaultExecutor } = {},
): Promise<string> {
  const db = opts.db ?? dbAdmin;
  const secret = JSON.stringify(payload);

  if (opts.existingId) {
    await db.execute(sql`select vault.update_secret(${opts.existingId}::uuid, ${secret})`);
    return opts.existingId;
  }

  // Pass an explicit null name (2-arg form) to match the repo's existing Vault
  // usage (supabase/migrations/…_stripe_fdw.sql) and avoid overload ambiguity.
  const rows = await db.execute(sql`select vault.create_secret(${secret}, null) as id`);
  const id = (rows[0] as { id?: string } | undefined)?.id;
  if (!id) throw new Error("vault.create_secret returned no id");
  return id;
}

/**
 * Read + JSON-parse an integration credential secret from Supabase Vault by
 * UUID. Returns `null` when the secret is missing. ADR-053.
 */
export async function getVaultSecret(
  id: string,
  opts: { db?: VaultExecutor } = {},
): Promise<Record<string, unknown> | null> {
  const db = opts.db ?? dbAdmin;
  const rows = await db.execute(sql`select decrypted_secret from vault.decrypted_secrets where id = ${id}::uuid`);
  const secret = (rows[0] as { decrypted_secret?: string } | undefined)?.decrypted_secret;
  if (!secret) return null;
  return JSON.parse(secret) as Record<string, unknown>;
}

/** Delete an integration credential secret from Vault (e.g. when an integration is removed). ADR-053. */
export async function deleteVaultSecret(id: string, opts: { db?: VaultExecutor } = {}): Promise<void> {
  const db = opts.db ?? dbAdmin;
  await db.execute(sql`delete from vault.secrets where id = ${id}::uuid`);
}

/**
 * Decrypt org integration credentials via the SQL helper `public.get_org_secret`
 * (PLA-332). Looks up the active `org_integrations` row by `(orgId, provider)`
 * and returns the Vault plaintext (JSON string), or `null` if missing.
 * Requires a privileged connection (`dbAdmin` / service_role).
 * `provider` matches `org_integrations.provider` (e.g. `"resend"`, `"documenso"`).
 */
export async function getOrgSecret(
  orgId: string,
  provider: string,
  opts: { db?: VaultExecutor } = {},
): Promise<string | null> {
  const db = opts.db ?? dbAdmin;
  const rows = await db.execute(sql`select public.get_org_secret(${orgId}::uuid, ${provider}) as secret`);
  const secret = (rows[0] as { secret?: string | null } | undefined)?.secret;
  return secret ?? null;
}

/**
 * Atomically save an integration's credentials to Vault and upsert its
 * `org_integrations` row (ADR-053). The Vault write + row insert/update run in a
 * single transaction so a failed insert can't orphan a newly-created secret;
 * updates reuse the existing secret id and clear the legacy `credentials` column.
 * `orgId: null` targets a platform-scoped integration.
 */
export async function saveIntegrationCredentialsToVault(input: {
  orgId: string | null;
  scope: "platform" | "org";
  provider: string;
  category?: string;
  credentials: Record<string, unknown>;
}): Promise<void> {
  await dbAdmin.transaction(async (tx) => {
    const orgClause = input.orgId === null ? isNull(orgIntegrations.orgId) : eq(orgIntegrations.orgId, input.orgId);
    const [existing] = await tx
      .select({ id: orgIntegrations.id, credentialsVaultId: orgIntegrations.credentialsVaultId })
      .from(orgIntegrations)
      .where(and(orgClause, eq(orgIntegrations.provider, input.provider)))
      .limit(1);

    const credentialsVaultId = await upsertVaultSecret(input.credentials, {
      existingId: existing?.credentialsVaultId,
      db: tx,
    });
    const now = new Date().toISOString();

    if (existing) {
      await tx
        .update(orgIntegrations)
        .set({
          credentialsVaultId,
          credentials: {},
          scope: input.scope,
          ...(input.category ? { category: input.category } : {}),
          isActive: true,
          verifiedAt: now,
          updatedAt: now,
        })
        .where(eq(orgIntegrations.id, existing.id));
    } else {
      await tx.insert(orgIntegrations).values({
        orgId: input.orgId,
        scope: input.scope,
        provider: input.provider,
        ...(input.category ? { category: input.category } : {}),
        credentialsVaultId,
        isActive: true,
        verifiedAt: now,
      });
    }
  });
}
