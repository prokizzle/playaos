# Anti-pattern: Action reset discards retry answers

## Problem

A React form action resolves with a validation or persistence error object. React
can still perform its native form reset. Controlled component state may retain
the draft while a select's DOM value resets to its first option; the next
submission then sends a different answer without a user change.

## Correction

When receipt state owns draft clearing and success replaces the form, prevent the
implicit native reset rather than weakening the draft-retention assertion:

```tsx
<form action={formAction} onReset={(event) => event.preventDefault()}>
  {/* controlled fields */}
</form>
```

Test the real action lifecycle: choose non-default values, return a failed save,
check every visible control, submit again, and inspect the second FormData.
State-only assertions and text-input-only checks can miss the select reset.
If explicit Reset is a product feature, implement it through the owning state
instead of preventing all resets without an alternative.

## Related
- [BRC public applications](../../../apps/brc-pickleball-club/context/intent/feature-public-applications.md)
- [Consumer isolation](../patterns/camp-consumer-isolation.md)
- [Receipt decision](../../decisions/059-public-application-receipts.md)

## Status
- **Created**: 2026-10-25
- **Status**: Active
