# ADR-001: Result Type + withErrorHandling for Server Actions

**Status**: Accepted
**Date**: 2025-01-15
**Context**: Server action error handling was inconsistent — some threw, some returned nulls, some swallowed errors silently.

## Decision

All server actions use the `withErrorHandling()` wrapper and return `Result<T>`:

```typescript
// Server action pattern
export const myAction = withErrorHandling(async (input: Input): Promise<Output> => {
  const { userId } = await requireAuth();
  const data = unwrap(await supabase.from("table").select("*").eq("id", id));
  return data;
});

// Client consumption
const result = await myAction(input);
if (result.success) {
  // result.data is typed
} else {
  // result.error is a structured error message
}
```

### Key components

- **`withErrorHandling(fn)`**: Wraps any async function, catches errors, returns `Result<T>`
- **`Result<T>`**: `{ success: true, data: T } | { success: false, error: string }`
- **`requireAuth()`**: Throws `AuthError` if not authenticated, returns `{ userId, role }`
- **`unwrap(response)`**: Throws if Supabase query has error, returns data
- **`unwrapMutation(response)`**: Same for mutations
- **Typed errors**: `AuthError`, `NotFoundError`, `ConflictError`, `ValidationError`
- **Logger**: Routes to Sentry in prod, console in dev

## Consequences

**Positive**:
- Components never need try/catch — just check `result.success`
- Errors are always logged (Sentry in prod)
- TypeScript enforces handling the error case
- Consistent pattern across 50+ server actions

**Negative**:
- Slight boilerplate per action (wrapper + requireAuth)
- Components must destructure result before using data

## Files

- `src/lib/errors/handler.ts` — `withErrorHandling`
- `src/lib/errors/result.ts` — `Result<T>` type
- `src/lib/errors/errors.ts` — typed error classes
- `src/lib/errors/helpers.ts` — `requireAuth`, `unwrap`, `unwrapMutation`
- `src/lib/errors/logger.ts` — `logError`, `logInfo`
