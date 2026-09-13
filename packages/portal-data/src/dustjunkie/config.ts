import { deleteVaultSecret } from "@playa-os/db";
import { dbAdmin } from "@playa-os/db/client";
import { orgIntegrations } from "@playa-os/db/schema";
import { and, eq } from "drizzle-orm";
import { z } from "zod";

import { DustjunkieNotEnabledError } from "./errors";

/**
 * Per-camp DustJunkie integration config (PLA-1180).
 *
 * Lives in one `org_integrations` row: `provider = "dustjunkie"`,
 * `category = "bike_rentals"`, `is_active` as the tenant flag, the camp's
 * DustJunkie identity in `metadata`, and no credentials. DustJunkie has no
 * secret, so there is no Vault write (never use `saveIntegrationCredentialsToVault`
 * here — it always creates a secret).
 *
 * The category must never be `transactional` or `campaigns`: `getEmailProvider`
 * picks the first active transactional row without filtering on provider, so a
 * DustJunkie row there would shadow the camp's email provider.
 *
 * `org_integrations` is RLS deny-all, so only `dbAdmin` can read it. Callers
 * pass the API key's `orgId`; nothing here ever falls back to another camp.
 */

export const DUSTJUNKIE_PROVIDER = "dustjunkie";
export const DUSTJUNKIE_CATEGORY = "bike_rentals";

const configField = z.string().trim().min(1);

export const dustjunkieConfigSchema = z.object({
  /** DustJunkie app id (public, in DustJunkie's page source). */
  appId: configField,
  /** The camp's DustJunkie `camp_id`, used to list its reservations. */
  campId: configField,
  /** Exact `camp_name` DustJunkie files camp-delivery requests under. */
  campName: configField,
  /** `source_page` label identifying this camp's submissions. */
  sourcePage: configField,
});

export type DustjunkieConfig = z.infer<typeof dustjunkieConfigSchema>;

/**
 * The camp's active DustJunkie config, or `null` when the camp has no row or
 * the row is inactive. Throws when an active row's metadata is invalid — that
 * is an operator misconfiguration, not "not enabled", and must not be hidden.
 */
export async function getDustjunkieConfig(orgId: string): Promise<DustjunkieConfig | null> {
  // category and scope are part of the contract but not enforced by the schema, so a
  // hand-written row left on the column default (category "transactional") must not
  // count as enabled — it would also be shadowing the camp's email provider.
  const row = await dbAdmin.query.orgIntegrations.findFirst({
    where: and(
      eq(orgIntegrations.orgId, orgId),
      eq(orgIntegrations.provider, DUSTJUNKIE_PROVIDER),
      eq(orgIntegrations.category, DUSTJUNKIE_CATEGORY),
      eq(orgIntegrations.scope, "org"),
      eq(orgIntegrations.isActive, true),
    ),
    columns: { metadata: true },
  });
  if (!row) return null;

  const parsed = dustjunkieConfigSchema.safeParse(row.metadata);
  if (!parsed.success) {
    // Field names only — never the metadata values.
    const fields = [...new Set(parsed.error.issues.map((issue) => issue.path.join(".") || "metadata"))];
    throw new Error(`DustJunkie integration config is invalid (${fields.join(", ")})`);
  }
  return parsed.data;
}

/** Like {@link getDustjunkieConfig}, but throws `DustjunkieNotEnabledError` when there is no active config. */
export async function requireDustjunkieConfig(orgId: string): Promise<DustjunkieConfig> {
  const config = await getDustjunkieConfig(orgId);
  if (!config) throw new DustjunkieNotEnabledError();
  return config;
}

/**
 * Operator helper (no route): create or update the camp's DustJunkie row and
 * switch it on. Select-then-update-or-insert inside a transaction, following
 * `saveIntegrationCredentialsToVault` — the unique index is an expression
 * index (`COALESCE(org_id, …), provider`), so there is no plain conflict target.
 */
export async function saveDustjunkieConfig(orgId: string, config: DustjunkieConfig): Promise<void> {
  const metadata = dustjunkieConfigSchema.parse(config);

  await dbAdmin.transaction(async (tx) => {
    const [existing] = await tx
      .select({ id: orgIntegrations.id, credentialsVaultId: orgIntegrations.credentialsVaultId })
      .from(orgIntegrations)
      .where(and(eq(orgIntegrations.orgId, orgId), eq(orgIntegrations.provider, DUSTJUNKIE_PROVIDER)))
      .limit(1);

    if (existing) {
      // Normalize the row to the no-credentials contract (ADR-088): clear any Vault pointer
      // and delete the secret it referenced, in the same transaction (#1955 review).
      await tx
        .update(orgIntegrations)
        .set({
          scope: "org",
          category: DUSTJUNKIE_CATEGORY,
          metadata,
          credentials: {},
          credentialsVaultId: null,
          isActive: true,
          updatedAt: new Date().toISOString(),
        })
        .where(eq(orgIntegrations.id, existing.id));
      if (existing.credentialsVaultId) await deleteVaultSecret(existing.credentialsVaultId, { db: tx });
    } else {
      await tx.insert(orgIntegrations).values({
        orgId,
        scope: "org",
        provider: DUSTJUNKIE_PROVIDER,
        category: DUSTJUNKIE_CATEGORY,
        metadata,
        credentials: {},
        isActive: true,
      });
    }
  });
}
