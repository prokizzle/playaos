# `@playa-os/portal-data`

Camp domain layer: contracts, queries, and orchestration used by the portal,
platform, API, and workers.

**Do not** put leaf host helpers, client-safe error classes, or DB-free
constants that MCP/casl/API middleware need in isolation — those belong in
`@playa-os/shared` (ADR-065).

## What belongs here

- Domain **contracts** (`./contracts/*`) — statuses, transitions, validators
- **Queries / mutations** against `@playa-os/db` scoped by `orgId`
- Camp integrations and workflows (applications, members, dues, email, shifts,
  shelters, Crowded, Givebutter, …)

## Imports

Subpaths are the primary API (the package root re-exports almost nothing):

```ts
import { isAdminRole, PROFILE_STATUS } from "@playa-os/portal-data/contracts";
import { listProfiles… } from "@playa-os/portal-data/queries/…";
```

Contracts may re-export leaf helpers from `@playa-os/shared` so camp call sites
have one import path — the source of truth for those helpers remains shared.

## Dependency rule

May depend on `@playa-os/shared` and `@playa-os/db`. Must not be imported by
`@playa-os/shared`. Avoid importing this package from client-only UI kits.
