# Pattern: Cache Invalidate Only

## Description
All cache revalidation goes through `invalidate.*` helpers from `@/lib/cache`. Never call `revalidatePath()` directly (except inside `src/lib/cache/invalidate.ts` and test mocks).

## When to Use
After any mutation that should refresh cached pages/data.

## Pattern
`import { invalidate } from "@/lib/cache"; ... invalidate.adminTickets();` — add a named helper in `invalidate.ts` rather than scattering `revalidatePath`.

## Example
```ts
// in invalidate.ts
adminTickets: () => revalidatePath("/admin/tickets"),
// in an action
invalidate.adminTickets();
```

When a mutation changes a gate owned by a parent layout, invalidate that layout, not only
its child page. Include route groups in the layout path: Next.js derives layout cache tags
from the filesystem route, including `(portal)`. Document signing uses the actual helper below so members signing from the
dashboard or another member route also get fresh onboarding data:

```ts
memberDocuments: () => {
  revalidatePath("/member/documents");
  revalidatePath("/(portal)/member", "layout");
},
```

`memberProfile` retains its existing page scope: shelter creation is an intermediate save, and invalidating the parent layout there would discard legacy sharing and payer-confirmation screens. Those flows explicitly refresh when finished. In PlayaOS mode the persistent shared onboarding component reloads canonical API progress and owns the transition. Keep document-signing layout invalidation immediate.

## Related
- [Decision: API-owned member onboarding](../../decisions/019-api-owned-member-onboarding.md)
- [Decision: Auth & Access](../../decisions/002-auth-access.md)
- [Feature: Auth & Access](../../intent/feature-auth-access.md)

- [Project Intent](../../intent/project-intent.md)
- [Decision: Tech Stack](../../decisions/001-tech-stack.md)

## Status
- **Created**: 2026-06-26
- **Status**: Active
