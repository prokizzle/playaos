# Pattern: Scope-keyed form boundary

## Description
A server page that renders forms bound to `eventScopeToken(scope)` puts them under one element keyed by that token. When the scope changes, the key changes, so React remounts the subtree and discards every draft. When the same scope revalidates, the key stays the same, so drafts and in-progress edits survive.

## When to Use
Any admin or member page whose actions are bound to the rendered scope token, and whose forms or client components hold user input: uncontrolled inputs, `useState` drafts, edit-row state, or drag state.

Read-only pages need no key. A component with no draft state needs none either, though keying its parent is harmless.

## Pattern
- Compute `const token = eventScopeToken(scope)` once, after the scope resolves.
- Bind every action to that `token`, and put `key={token}` on the outermost element that contains the forms. One key on the page root covers forms added later.
- Key by the token itself, not by `scope.event?.id`. The annual scope has no event id, and the token already encodes both cases.
- Test it: render the page for scope A, then for scope B, and assert that the returned element's `key` is set and differs.

Guard bead playa-0i3qp.11.25 will enforce this for scope-bound pages.

## Example
From `apps/portal/src/app/admin/sap/page.tsx`:

```tsx
const token = eventScopeToken(requestScope);
// ...
// Keyed by scope: switching events remounts every form, so no draft from event A survives into B.
return (
  <div key={token} className="space-y-6">
    <SapDayAllocations addAction={addDayAllocation.bind(null, token)} /* ... */ />
  </div>
);
```

The test shape, from `apps/portal/src/app/admin/sap/page-auth.test.tsx`:

```tsx
const keyFor = async (eventId: string) => {
  const scope = { kind: "event", year: 2026, event: { id: eventId, status: "published", name: eventId } };
  h.getOperationsPageScope.mockResolvedValue({ orgId: "org-1", userId: "u-1", scope });
  return ((await AdminSapPage()) as { key: string | null }).key;
};

const keyA = await keyFor(EVENT_A);
const keyB = await keyFor(EVENT_B);
expect(keyA).toBeTruthy();
expect(keyB).not.toBe(keyA);
```

## Files Using This Pattern
- `apps/portal/src/app/admin/sap/page.tsx`
- `apps/portal/src/app/admin/shelters/page.tsx`
- `apps/portal/src/app/admin/shelters/map/page.tsx`
- `apps/portal/src/app/admin/headcounts/page.tsx` (`MealsSection`)
- `apps/portal/src/app/admin/budget/page.tsx`, `apps/portal/src/app/admin/bikes/page.tsx`, `apps/portal/src/app/admin/kitchen/page.tsx`
- `apps/portal/src/app/member/bikes/page.tsx`, `apps/portal/src/app/member/packing/page.tsx`, `apps/portal/src/app/member/meetings/page.tsx`, `apps/portal/src/app/member/group/page.tsx`

## Related
- [Anti-pattern: Scope-bound form survives a scope change](../anti-patterns/scope-bound-form-survives-scope-change.md)
- [Decision: canonical event operations](../../decisions/065-canonical-event-operations.md)
- [Feature: Event operations](../../intent/feature-event-operations.md)

## Status
- **Created**: 2026-11-06
- **Status**: Active
