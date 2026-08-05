# Pattern: Schema Domain Imports

## Description

Import Drizzle tables from domain subpaths under `@playa-os/db/schema/*` instead of the
compatibility mega-barrel whenever you only need one domain.

## When to Use

Any new or touched import of schema tables in apps, services, or packages — especially Node
entrypoints (API, workers, MCP) where evaluating the full schema hurts cold start.

## Pattern

1. Prefer the tightest subpath that covers the tables you need.
2. Use `@playa-os/db/schema/tenancy` when you need organizations + profiles together.
3. Use `@playa-os/db/schema/enums` for shared enums.
4. Leave the barrel `@playa-os/db/schema` only for legacy call sites you are not editing.

## Example

```ts
// packages/portal-auth/src/org-context.ts
import { organizations } from "@playa-os/db/schema/organizations";

// packages/portal-infra/src/api/auth.ts
import { profiles } from "@playa-os/db/schema/profiles";

// packages/portal-auth/src/context.ts — tenancy bundle when both are required
import { organizations, profiles } from "@playa-os/db/schema/tenancy";
```

## Files Using This Pattern

- `packages/portal-auth/src/org-context.ts` — organizations subpath
- `packages/portal-infra/src/api/auth.ts` — profiles subpath
- `packages/portal-auth/src/context.ts` — tenancy subpath
- `packages/db/src/schema/*.ts` — domain modules that document preferred import paths

## Related

- [Decision: Schema Domain Exports](../../decisions/012-schema-domain-exports.md)
- [Decision: Monorepo Architecture](../../decisions/002-monorepo-architecture.md)
- ADR: [064](../../../docs/decisions/064-db-schema-domain-subpath-exports.md)

## Status
- **Created**: 2026-08-04
- **Status**: Active
