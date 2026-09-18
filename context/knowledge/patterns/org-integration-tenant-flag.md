# Pattern: Org Integration Tenant Flag

## Description

A per-camp outside integration stores its "on" switch and its non-secret identity in one
`org_integrations` row:
- `is_active` is the flag;
- `metadata` holds the identity;
- `category` is always an explicit, non-email value.

The lookup fails closed and has no default identity.

## When to Use

- A camp-tenant integration that one camp may have and another may not (DustJunkie, SheetDB).
- Identity that differs per camp and must never come from env.
- When the integration **has a secret**, keep this row shape and add Vault on the same row
  (`credentials_vault_id`, ADR-053). The rules below still hold.

## Pattern

1. **One row per camp per provider.** The unique index is `(COALESCE(org_id, …), provider)`.
2. **Always write `category` explicitly, and never use `transactional` or `campaigns`.** The column
   defaults to `transactional`, and `getEmailProvider` picks the first active transactional row
   without looking at `provider`.
3. **`scope: "org"`**, so the platform-scope resolver never matches.
4. **Validate `metadata` with a schema whose fields are `trim().min(1)`**, so a blank value is
   invalid instead of slipping past `??`.
5. **Read with `dbAdmin`, filtering on `orgId`, `provider`, `category`, `scope` and `isActive`.** RLS is
   deny-all, and the database enforces neither `category` nor `scope`, so a hand-written row left on
   the default category must not count as enabled.
6. **Return `null` for no row or an inactive row, and throw for an active row with bad metadata.**
   The error names fields, not values.
7. **Wrap `null` in a typed not-enabled error that does not extend the vendor error class.** Routes
   map it to 403; vendor failures go to 502, and an `instanceof` check must not confuse the two.
8. **Write with select-then-update-or-insert in a transaction.** The unique index is an expression
   index, so there is no plain `onConflictDoUpdate` target. With no secret, do not call
   `saveIntegrationCredentialsToVault`: it always creates one. **When the integration does hold a
   secret, put it in Vault and point `credentials_vault_id` at it** — never `metadata` or
   `credentials`. The secret is written with `upsertVaultSecret(value, { existingId, db: tx })`
   inside the same transaction, and cleared with `deleteVaultSecret(existingId, { db: tx })` when
   the row is disconnected. SheetDB is the worked example
   (`packages/portal-data/src/sheetdb/config.ts`).
9. **Take the org only from the authenticated context** (API key or session). Never provide a
   fallback identity.

## Example

The snippets below are condensed from `packages/portal-data/src/dustjunkie/config.ts` (PLA-1180).

The config schema rejects blank strings:

```ts
export const DUSTJUNKIE_PROVIDER = "dustjunkie";
export const DUSTJUNKIE_CATEGORY = "bike_rentals";

const configField = z.string().trim().min(1);

export const dustjunkieConfigSchema = z.object({
  appId: configField,
  campId: configField,
  campName: configField,
  sourcePage: configField,
});
```

The read fails closed. No row or an inactive row gives `null`; bad metadata on an active row throws:

```ts
export async function getDustjunkieConfig(orgId: string): Promise<DustjunkieConfig | null> {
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

export async function requireDustjunkieConfig(orgId: string): Promise<DustjunkieConfig> {
  const config = await getDustjunkieConfig(orgId);
  if (!config) throw new DustjunkieNotEnabledError();
  return config;
}
```

The operator write has an explicit category and scope, empty credentials and no Vault. Updating an
existing row normalizes it: a stale Vault pointer is cleared and its secret deleted in the same
transaction.

```ts
await dbAdmin.transaction(async (tx) => {
  const [existing] = await tx
    .select({ id: orgIntegrations.id, credentialsVaultId: orgIntegrations.credentialsVaultId })
    .from(orgIntegrations)
    .where(and(eq(orgIntegrations.orgId, orgId), eq(orgIntegrations.provider, DUSTJUNKIE_PROVIDER)))
    .limit(1);

  if (existing) {
    await tx
      .update(orgIntegrations)
      .set({
        scope: "org", category: DUSTJUNKIE_CATEGORY, metadata, credentials: {},
        credentialsVaultId: null, isActive: true, updatedAt: new Date().toISOString(),
      })
      .where(eq(orgIntegrations.id, existing.id));
    if (existing.credentialsVaultId) await deleteVaultSecret(existing.credentialsVaultId, { db: tx });
  } else {
    await tx.insert(orgIntegrations).values({
      orgId, scope: "org", provider: DUSTJUNKIE_PROVIDER, category: DUSTJUNKIE_CATEGORY,
      metadata, credentials: {}, isActive: true,
    });
  }
});
```

The not-enabled error sits outside the vendor error hierarchy (`errors.ts`):

```ts
export class DustjunkieError extends Error { /* vendor failed → 502 */ }
export class DustjunkieNotEnabledError extends Error { /* camp not switched on → 403 */ }
```

Every route-facing service function starts from the key's org:

```ts
export async function getBikeRentalCatalog(orgId: string, delivery = MEMBER_DELIVERY) {
  const config = await requireDustjunkieConfig(orgId);
  return getDustjunkieCatalog(config, delivery);
}
```

The route adapter maps every error family in one helper rather than per route. The portal-infra
translations are required: `errorHandler` only maps `ApiError`, so anything else becomes a 500.

```ts
// services/api/src/routes/v1/bike-rentals.ts
async function callDustjunkie<T>(orgId: string, path: string, fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (err) {
    if (err instanceof DustjunkieNotEnabledError) throw new ForbiddenError(err.message);
    if (err instanceof DustjunkieError) {
      captureException(err, { orgId, path }); // no request input
      throw new ApiError("DustJunkie is unavailable", "UNKNOWN", 502);
    }
    if (err instanceof PortalValidationError) throw new ValidationError(err.message, err.fields);
    if (err instanceof PortalConflictError) throw new ConflictError(err.message);
    if (err instanceof PortalNotFoundError) throw new ApiError(err.message, "NOT_FOUND", 404);
    throw err; // DB failures stay on the 500 path
  }
}

// In a handler:
const items = await callDustjunkie(orgId, c.req.path, () => getBikeRentalCatalog(orgId, delivery));
```

## Anti-shapes

- **Relying on the `category` column default.** The row becomes an email-provider candidate for
  that camp.
- **Env vars with a real camp's values as defaults** (`process.env.X ?? "<waffles id>"`). A camp
  with no config inherits another camp's identity.
- **Reading the row through `dbRls`.** The table has no policies, so the read returns nothing and
  looks like "not enabled".
- **`saveIntegrationCredentialsToVault` with empty credentials.** It creates a pointless Vault
  secret.
- **Making the not-enabled error a subclass of the vendor error.** A camp that is not switched on
  would be reported as a vendor outage (502) and paged to Sentry.

## Files Using This Pattern

- `packages/portal-data/src/dustjunkie/config.ts`: flag and config lookup, operator write
- `packages/portal-data/src/dustjunkie/errors.ts`: not-enabled error outside the vendor hierarchy
- `packages/portal-data/src/dustjunkie/service.ts`: every entry point calls `requireDustjunkieConfig`
- `packages/portal-data/src/sheetdb/config.ts`: same row shape with the identity in Vault (ADR-053)
- `packages/portal-data/src/sheetdb/errors.ts`: `SheetdbNotEnabledError` outside `SheetdbError`
- `packages/portal-data/src/sheetdb/service.ts`: `syncGoogleSheets` starts from `requireSheetdbConfig`
- `services/api/src/routes/v1/bike-rentals.ts`: 403 / 502 mapping
- Related reader that motivates the category rule: `packages/portal-data/src/email/providers/resolve.ts`

## Related

- [Decision: Per-Camp Integration Config Without Credentials](../../decisions/030-per-org-integration-config-without-credentials.md)
- [Feature: Camp Logistics](../../intent/feature-camp-logistics.md)
- [Feature: Reporting and Audit](../../intent/feature-reporting-and-audit.md)
- [Feature: Multi-Tenancy and Org Context](../../intent/feature-multi-tenancy.md)
- [Pattern: Domain Logic in portal-data](domain-logic-in-portal-data.md)
- [Pattern: Org-Scoped Query](org-scoped-query.md)
- [Pattern: RLS Dual Client](rls-dual-client.md)
- [ADR-088](../../../docs/decisions/088-per-org-integration-config-without-credentials.md)

## Status
- **Created**: 2026-09-13 (Phase: Build)
- **Status**: Active
