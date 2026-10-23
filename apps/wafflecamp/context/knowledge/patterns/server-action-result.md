# Pattern: Server Action Result

## Description
Portal server actions are wrapped with `withErrorHandling()` and return a `Result<T>`. They use `requireAuth()` for auth and `unwrap()` / `unwrapMutation()` for Supabase calls, throwing typed errors (`AuthError`, `NotFoundError`, `ConflictError`, `ValidationError`) that the wrapper converts into a structured result.

## When to Use
All `(portal)` server actions (member/admin mutations and queries). NOT for auth-flow actions (login/verify/password) — those return their own shapes and call `redirect()` outside try/catch.

## Pattern
`withErrorHandling(async () => { const user = await requireAuth(); const row = unwrap(await supabase...); return data; }) → Result<T>`. Keep `redirect()` outside the wrapped body.

## Example
```ts
export const updateThing = (input: Input) =>
  withErrorHandling(async () => {
    const user = await requireAuth();
    const row = unwrapMutation(await supabase.from("things").update(input).eq("id", input.id).select().single());
    invalidate.things();
    return row;
  });
```

## Related
- [Project Intent](../../intent/project-intent.md)
- [Decision: Tech Stack](../../decisions/001-tech-stack.md)

## Status
- **Created**: 2026-06-26
- **Status**: Active
