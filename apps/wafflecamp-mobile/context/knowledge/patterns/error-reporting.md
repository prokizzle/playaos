# Pattern: Classify expected errors and report actionable faults

## Description
Use the shared logger and user-error mapper, keeping expected validation rejection distinct from application faults.

## When to Use
Reporting request failures or presenting errors from hooks and screens.

## Pattern
Use logger.captureException for unexpected errors, with operation context. Use getUserErrorMessage for user-facing text rather than leaking endpoint internals. queryClient treats ApiError 400/422 as expected warnings; draft saving additionally classifies network/auth/server/validation outcomes. Avoid assuming every failed draft should produce a Sentry exception.

## Example
Excerpt from [lib/query-client.ts](../../../lib/query-client.ts):

```typescript
    mutations: {
      onError: (error) => {
        if (isRejectedPayload(error)) {
          logger.warn('mutation: payload rejected, not capturing to Sentry');
          return;
        }
        logger.captureException(error, { context: 'mutation' });
      },
    },
```

## Files Using This Pattern
- [lib/logger.ts](../../../lib/logger.ts)
- [lib/user-error.ts](../../../lib/user-error.ts)
- [lib/query-client.ts](../../../lib/query-client.ts)
- [hooks/use-auto-save-draft.ts](../../../hooks/use-auto-save-draft.ts)

## Related
- [Decision: Runtime authentication and mixed data access](../../decisions/002-auth-and-backend-boundaries.md)
- [Decision: Verification and Expo release workflow](../../decisions/008-verification-and-release.md)
- [Feature: Camp applications](../../intent/feature-applications.md)
- [Feature: Bike rental requests](../../intent/feature-bike-rentals.md)
- [Feature: Updates and failure recovery](../../intent/feature-updates-and-recovery.md)

## Status
- **Created:** 2026-10-09 (Phase: Learn)
- **Status:** Active
- **Note:** Examples are verbatim excerpts of the existing source, not new implementations.

## Client security review outcome — 2026-10-27

[Client security boundaries](../../decisions/017-client-security-boundaries.md) records trusted role resolution, legacy S256 sign-in, diagnostic data minimization and Android backup exclusion. Existing account/data services and canonical native activation gates remain separate.
