# Pattern: Component-Action Injection

## Description

Components receive server actions as props rather than importing them, so they can be unit tested
without mocking modules.

## When to Use

Components that trigger server actions and warrant isolated tests.

## Pattern

Define a `FooActions` interface; the parent wires concrete actions in. Tests pass `vi.fn()`.

Where actions are imported directly instead, mock the module with
`vi.mock("../actions", () => ({ … }))`.

## Example

```tsx
// parent (server component)
<AddGroupMemberForm action={addGroupMemberAction} />

// test
render(<AddGroupMemberForm action={vi.fn()} />);
```

## Files Using This Pattern

- `apps/portal/src/app/member/group/add-group-member-form.tsx`
- `apps/portal/src/app/member/group/edit-group-member-form.tsx`
- Admin components throughout `apps/portal/src/app/admin/**`

## Related

- [Decision: Tech Stack](../../decisions/001-tech-stack.md)
- [Pattern: Server Action Authorization](server-action-authorization.md)

## Status
- **Created**: 2026-07-29
- **Status**: Active
