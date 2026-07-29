# Anti-Pattern: Narrow Test Scope After Adding a Dependency

## Description

Adding an import to a page, layout, or component and then running only the tests you wrote,
rather than the suite for the file you changed.

## Why It Breaks

Modules under `@playa-os/portal-data/queries/**` import `dbAdmin` at module scope, which requires
`DATABASE_URL`. Any test that renders a component importing one of them must mock it.

Adding such an import to a shared layout breaks every sibling test that renders it — tests you did
not write and will not see unless you run them. This happened twice in one session on PLA-970,
each time surfacing first in CI.

The related failure is a test that models the API instead of the caller, so it passes while the
real path is broken.

## Wrong

```ts
// layout.tsx — new import
import { getLeadGroup } from "@playa-os/portal-data/queries/member-groups";

// then only running the tests you added
pnpm vitest run apps/portal/src/app/member/group/
// layout.gate.test.tsx now fails in CI:
//   Error: DATABASE_URL or POSTGRES_URL must be set
```

```ts
// a test that models the API rather than the browser — passes while the feature is broken
form({ hasEpipen: "false" })   // no browser ever sends this for an unchecked box
```

## Right

```ts
// mock the new dependency in every test that renders the importer
vi.mock("@playa-os/portal-data/queries/member-groups", () => ({
  getLeadGroup: () => Promise.resolve(null),
}));
```

Run the whole affected suite, not the diff's slice:

```bash
pnpm vitest run --pool=forks --exclude '**/.claude/**' \
  apps/portal/src packages/portal-data/src packages/portal-infra/src
```

And model the real caller — omit the key, as a browser does:

```ts
form({ target_profile_id: "member-1", phone: "5551234567" })  // hasEpipen absent
```

## Related

- [Pattern: Component-Action Injection](../patterns/component-action-injection.md)
- [Framework: Definition of Done](../../.context-mesh-framework.md)

## Status
- **Created**: 2026-07-29
- **Status**: Active
