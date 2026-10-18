# Pattern: Debounced asynchronous search

## Description
Each query change invalidates earlier requests, including requests already in flight. Resetting a selection and unmounting must invalidate them too.

## When to Use
Member, payer, mate, and shelter pickers that request suggestions after typing.

## Pattern
Use the shared search hook. Clear old selectable results immediately; debounce only the new request. Apply success, failure and loading updates only when their generation is current. The exposed query reset uses the same invalidation path as typing.

## Example
From the shared onboarding hook:

```tsx
const request = ++generation.current;
setResults([]);
const found = await searchFn(value);
if (request === generation.current) setResults(found);
```

The request is inside the debounce callback; the generation changes immediately when the user types. Clearing a timer alone cannot cancel a request already awaiting the server.

## Files Using This Pattern
- `packages/ui-default/src/onboarding/hooks/use-debounced-search.ts` — generation guard and cleanup.
- `packages/ui-default/src/onboarding/hooks/use-member-search.ts` — member search adapter.
- `packages/ui-default/src/onboarding/components/rv-form.tsx` — payer and mate pickers.
- `packages/ui-default/src/onboarding/components/join-form.tsx` — shelter picker.

## Related
- [Feature: Member onboarding](../../intent/feature-member-onboarding.md)
- [Decision: API-owned onboarding](../../decisions/056-api-owned-member-onboarding.md)

## Status
- **Created**: 2026-10-18
- **Status**: Active
