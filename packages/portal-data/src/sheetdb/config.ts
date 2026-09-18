import { deleteVaultSecret, getVaultSecret, upsertVaultSecret } from "@playa-os/db";
import { dbAdmin } from "@playa-os/db/client";
import { orgIntegrations } from "@playa-os/db/schema";
import { and, eq } from "drizzle-orm";
import { z } from "zod";

import { SheetdbError, SheetdbNotEnabledError } from "./errors";

/**
 * Per-camp SheetDB integration config (PLA-1187).
 *
 * One `org_integrations` row: `provider = "sheetdb"`, `category = "google_sheets"`,
 * `scope = "org"`, `is_active` as the tenant flag. The SheetDB API id is a
 * secret (anyone holding it can read and overwrite the sheet), so it is stored
 * in Supabase Vault and referenced by `credentials_vault_id` (ADR-053) rather
 * than in `metadata` or the legacy `credentials` jsonb. `metadata` holds `{}`.
 *
 * The category must never be `transactional` or `campaigns`: `getEmailProvider`
 * picks the first active transactional row without filtering on provider, so a
 * SheetDB row there would shadow the camp's email provider.
 *
 * `org_integrations` is RLS deny-all, so only `dbAdmin` can read it. Callers
 * pass the API key's `orgId`; nothing here ever falls back to another camp.
 */

export const SHEETDB_PROVIDER = "sheetdb";
export const SHEETDB_CATEGORY = "google_sheets";

const configField = z.string().trim().min(1);

export const sheetdbConfigSchema = z.object({
  /** SheetDB API id for the camp's unified export spreadsheet (`sheetdb.io/api/v1/<apiId>`). */
  apiId: configField,
});

export type SheetdbConfig = z.infer<typeof sheetdbConfigSchema>;

/**
 * The camp's active SheetDB config, or `null` when the camp has no row or the
 * row is inactive. Throws when an active row points at a missing/invalid Vault
 * secret — that is an operator misconfiguration, not "not enabled", and must
 * not be hidden.
 */
export async function getSheetdbConfig(orgId: string): Promise<SheetdbConfig | null> {
  // category and scope are part of the contract but not enforced by the schema, so a
  // hand-written row left on the column default (category "transactional") must not
  // count as enabled — it would also be shadowing the camp's email provider.
  const row = await dbAdmin.query.orgIntegrations.findFirst({
    where: and(
      eq(orgIntegrations.orgId, orgId),
      eq(orgIntegrations.provider, SHEETDB_PROVIDER),
      eq(orgIntegrations.category, SHEETDB_CATEGORY),
      eq(orgIntegrations.scope, "org"),
      eq(orgIntegrations.isActive, true),
    ),
    columns: { credentialsVaultId: true },
  });
  if (!row) return null;
  if (!row.credentialsVaultId) throw new SheetdbError("SheetDB integration is active but has no Vault secret");

  const secret = await getVaultSecret(row.credentialsVaultId);
  if (!secret) throw new SheetdbError("SheetDB integration Vault secret could not be read");

  const parsed = sheetdbConfigSchema.safeParse(secret);
  if (!parsed.success) {
    // Field names only — never the secret values.
    const fields = [...new Set(parsed.error.issues.map((issue) => issue.path.join(".") || "secret"))];
    throw new SheetdbError(`SheetDB integration config is invalid (${fields.join(", ")})`);
  }
  return parsed.data;
}

/** Like {@link getSheetdbConfig}, but throws `SheetdbNotEnabledError` when there is no active config. */
export async function requireSheetdbConfig(orgId: string): Promise<SheetdbConfig> {
  const config = await getSheetdbConfig(orgId);
  if (!config) throw new SheetdbNotEnabledError();
  return config;
}

/**
 * Operator helper (no route): create or update the camp's SheetDB row, write its
 * API id to Vault, and switch it on. Select-then-update-or-insert inside a
 * transaction — the unique index is an expression index
 * (`COALESCE(org_id, …), provider`), so there is no plain conflict target. The
 * Vault write and the row upsert share the transaction so a failed write cannot
 * orphan a newly-created secret.
 */
export async function saveSheetdbConfig(orgId: string, config: SheetdbConfig): Promise<void> {
  const { apiId } = sheetdbConfigSchema.parse(config);

  await dbAdmin.transaction(async (tx) => {
    const [existing] = await tx
      .select({ id: orgIntegrations.id, credentialsVaultId: orgIntegrations.credentialsVaultId })
      .from(orgIntegrations)
      .where(and(eq(orgIntegrations.orgId, orgId), eq(orgIntegrations.provider, SHEETDB_PROVIDER)))
      .limit(1);

    const credentialsVaultId = await upsertVaultSecret({ apiId }, { existingId: existing?.credentialsVaultId, db: tx });

    if (existing) {
      await tx
        .update(orgIntegrations)
        .set({
          scope: "org",
          category: SHEETDB_CATEGORY,
          metadata: {},
          credentials: {},
          credentialsVaultId,
          isActive: true,
          updatedAt: new Date().toISOString(),
        })
        .where(eq(orgIntegrations.id, existing.id));
    } else {
      await tx.insert(orgIntegrations).values({
        orgId,
        scope: "org",
        provider: SHEETDB_PROVIDER,
        category: SHEETDB_CATEGORY,
        metadata: {},
        credentials: {},
        credentialsVaultId,
        isActive: true,
      });
    }
  });
}

/**
 * Remove the camp's SheetDB integration and purge its Vault secret. Row delete
 * and secret purge run in one transaction so a disconnect cannot leave an
 * orphaned secret.
 */
export async function disconnectSheetdbConfig(orgId: string): Promise<void> {
  await dbAdmin.transaction(async (tx) => {
    const [row] = await tx
      .select({ credentialsVaultId: orgIntegrations.credentialsVaultId })
      .from(orgIntegrations)
      .where(and(eq(orgIntegrations.orgId, orgId), eq(orgIntegrations.provider, SHEETDB_PROVIDER)))
      .limit(1);
    await tx
      .delete(orgIntegrations)
      .where(and(eq(orgIntegrations.orgId, orgId), eq(orgIntegrations.provider, SHEETDB_PROVIDER)));
    if (row?.credentialsVaultId) await deleteVaultSecret(row.credentialsVaultId, { db: tx });
  });
}
