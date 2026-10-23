# Pattern: Supabase RLS vs Service Client

## Description
Default to the RLS-bound client (`createClient` / `createServerClient`) so queries are scoped to the signed-in user. Use `createServiceClient()` (RLS bypass) only in admin/server contexts that legitimately need cross-user access.

## When to Use
Every Supabase query: pick the client by trust boundary. Member-facing reads/writes → RLS client. Admin aggregations, webhooks, system jobs → service client.

## Pattern
RLS client for own-data; service client only when you can justify bypassing RLS. Never use the service client to sidestep an RLS policy that should exist.

## Example
```ts
const supabase = await createClient();              // RLS, member context
const admin = createServiceClient();                // bypass, admin/webhook context
```

For application submission, keep form writes under member RLS. The server may use the service client for the fixed `pending` profile status only after authenticating the user, validating the transition, and saving the application; scope it to the authenticated user ID. Do not relax the protected-column guard.

## Related
- [Decision: Legacy Apple notification revocation](../../decisions/020-legacy-apple-revocation.md)
- [Project Intent](../../intent/project-intent.md)
- [Decision: Auth & Access](../../decisions/002-auth-access.md)

## Status
- **Created**: 2026-06-26
- **Status**: Active
