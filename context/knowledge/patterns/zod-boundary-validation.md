# Pattern: Zod Boundary Validation

## Description

External input is validated with Zod at the boundary. No manual `if (!field)` checks.

## When to Use

API routes, webhooks (after signature validation), and any handler receiving a JSON body or
untrusted parameter.

## Pattern

Use `schema.safeParse(...)` and return a structured error on failure. For multi-action endpoints
use `z.discriminatedUnion("action", [...])`. Queue payloads are validated at enqueue time.

Prefer `drizzle-zod` to derive schemas from the database schema so validation cannot drift from
the table definition.

## Example

```ts
// services/api/src/routes/public/marketplace.ts
const parsed = createListingSchema.safeParse(await c.req.json().catch(() => null));
if (!parsed.success) return apiError(c, "VALIDATION", parsed.error);

if (!uuidParam.safeParse(listingId).success) {
  return apiError(c, "VALIDATION", "invalid id");
}
```

## Files Using This Pattern

- `services/api/src/routes/v1/**` — REST endpoints
- `services/api/src/routes/public/marketplace.ts` — public surface
- `services/api/src/routes/webhooks/db.ts` — webhook payloads
- `packages/queue/**` — enqueue-time payload validation

## Related

- [Decision: API Paradigm](../../decisions/010-api-paradigm.md)
- [Feature: Public API and Embeds](../../intent/feature-public-api-and-embeds.md)
- ADR: [010](../../../docs/decisions/010-drizzle-zod-schema-validation.md)

## Status
- **Created**: 2026-07-29
- **Status**: Active
