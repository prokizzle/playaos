# Anti-Pattern: Direct revalidatePath Call

## Description

Calling Next.js `revalidatePath()` directly instead of going through `invalidate.*`.

## Why It Breaks

Cache keys end up scattered across the codebase with no single place to see what a mutation
invalidates. A path renamed in one place silently stops being revalidated in another, and stale
data appears with no error.

Centralising also means a new surface can be added to an existing invalidation in one edit.

## Wrong

```ts
import { revalidatePath } from "next/cache";
revalidatePath("/member/group");
```

## Right

```ts
import { invalidate } from "@playa-os/portal-infra/cache";
invalidate.memberGroup();
```

Add the entry to `packages/portal-infra/src/cache/invalidate.ts` — the only file permitted to call
`revalidatePath` (test mocks excepted). A lint rule enforces this.

## Related

- [Pattern: Server Action Authorization](../patterns/server-action-authorization.md)
- [Decision: Tech Stack](../../decisions/001-tech-stack.md)

## Status
- **Created**: 2026-07-29
- **Status**: Active
