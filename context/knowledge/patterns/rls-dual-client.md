# Pattern: RLS Dual Client (dbAdmin vs dbRls)

## Description

Two database clients with different privilege. `dbAdmin` connects as a privileged role and
bypasses Row-Level Security. `dbRls` connects as a restricted role and runs queries inside a
transaction with Supabase JWT claims injected, so RLS policies fire.

## When to Use

**`dbAdmin`** — webhooks, cron, background jobs, migrations, and privileged helpers that
legitimately run without a user context.

**`dbRls`** — queries made on behalf of a signed-in person where you want the database to enforce
ownership rather than trusting the application to filter correctly.

## Pattern

Choose explicitly at every call site. There is no default client — the unscoped `db` export was
removed so the choice cannot be made by accident.

For `dbRls`, build a token from the authenticated context and run the query inside the callback.
The claims become `sub` (Supabase user id) and `org_id`, which is exactly what the RLS policies
read.

## Example

Writing under the member's own token, so the `listings_insert_own` policy binds the row to
`(user_id, org_id)` — the database, not the application, guarantees attribution:

```ts
// packages/db/src/queries/camp-marketplace.ts
const [row] = await dbRls.rls(buildRlsToken(ctx), (tx) =>
  tx.insert(listings).values({
    userId: ctx.supabaseUserId,
    orgId: ctx.orgId,
    scope: "camp",
    title: input.title,
    // …
  }).returning({ id: listings.id }),
);
```

The token shape:

```ts
// packages/db/src/rls.ts
export function buildRlsToken(ctx: { supabaseUserId: string; orgId: string }): RlsToken {
  return { sub: ctx.supabaseUserId, org_id: ctx.orgId, role: "authenticated" };
}
```

## Files Using This Pattern

- `packages/db/src/client.ts` — both clients; `dbRls` is lazily initialised via a Proxy
- `packages/db/src/rls.ts` — token construction
- `packages/db/src/queries/camp-marketplace.ts` — member-scoped writes under RLS
- `packages/db/src/queries/applications.ts` — mixed privileged and member-scoped access

## Related

- [Anti-pattern: Unhandled driver type discovery](../anti-patterns/unhandled-driver-type-discovery.md)
- [Anti-pattern: Waiting on the database without a limit](../anti-patterns/unbounded-database-wait.md)

- [Decision: Multi-Tenancy Model](../../decisions/003-multi-tenancy-model.md)
- [Decision: Marketplace Scope and Visibility](../../decisions/009-marketplace-scope.md)
- [Pattern: Org-Scoped Query](org-scoped-query.md)

## Status
- **Created**: 2026-07-29
- **Status**: Active
