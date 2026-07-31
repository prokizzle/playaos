# `@playa-os/shared`

Leaf platform primitives for every PlayaOS app and package.

**Do not** put Drizzle queries, org-scoped mutations, or camp business
orchestration here — those belong in `@playa-os/portal-data` (ADR-065).

## What belongs here

- Host / domain helpers (`BASE_DOMAIN`, `orgOrigin`)
- Feature flags, Burning Man public API client (`./playa`), storage helpers (`./storage`)
- Embed constants (`./embed`), shift travel-date validation (`./shifts`)
- Client-safe `ForbiddenError`, profile role unions (`Role`, `ADMIN_ROLES`, `isAdminRole`)
- Icons and other zero-DB shared constants

## Imports

Prefer subpaths when a module has heavy or env-sensitive side effects:

```ts
import { BASE_DOMAIN } from "@playa-os/shared";
import { ADMIN_ROLES, type Role } from "@playa-os/shared/types";
import { validateShiftAssignment } from "@playa-os/shared/shifts";
import { upload… } from "@playa-os/shared/storage"; // not on the barrel
```

## Dependency rule

This package may only depend on external libraries (and never on
`@playa-os/db` or `@playa-os/portal-*`). Other workspace packages may depend on
it, including `portal-data`.
