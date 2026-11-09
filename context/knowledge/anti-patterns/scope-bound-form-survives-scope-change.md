# Anti-pattern: Scope-bound form survives a scope change

## Problem

A server page binds an action to the rendered scope with `action.bind(null, eventScopeToken(scope))`. It then renders an uncontrolled form, or a client component that holds draft state, under that action. A soft navigation or `router.refresh()` that changes the selected event re-renders the page with a new token, but React reconciles the same tree in place. The form keeps its DOM values and its client state.

The draft typed for event A then submits into event B. The token is valid, because it is B's, so the server accepts it. No guard or resolver can catch this: the request is correctly authorized, it just carries the wrong data.

Instances found so far:

- #2296: `MealsSection` on `/admin/headcounts`.
- #2303: the add form on the event dates page.
- #2301: Add Day (`SapDayAllocations`), Assign SAP (`SapAssignmentForm`) and Overall Allocation on `/admin/sap`. The same PR also keyed `/admin/shelters` (`SheltersTable` edits) and `/admin/shelters/map` (`ShelterMap` drag state).

## Use Instead

Key the subtree that holds scope-bound forms by the scope token. See [Pattern: Scope-keyed form boundary](../patterns/scope-keyed-form-boundary.md). `src/__tests__/scope-keyed-forms.test.ts` fails the build on a new unkeyed instance.

Do not clear drafts with an effect that watches the token. It runs after the render that already shows A's draft beside B's action, and it misses uncontrolled DOM values.

## Related
- [Pattern: Scope-keyed form boundary](../patterns/scope-keyed-form-boundary.md)
- [Decision: canonical event operations](../../decisions/065-canonical-event-operations.md)
- [Feature: Event operations](../../intent/feature-event-operations.md)

## Status
- **Created**: 2026-11-06
- **Status**: Active
