# Pattern: Realtime Updates

## Description

Live-updating views subscribe to Supabase Realtime channels and refresh the server-rendered tree
rather than maintaining a parallel client-side cache.

## When to Use

Views where several people act at once — check-in, shift signup, payments, notifications.

## Pattern

A `use-realtime-*` hook subscribes to a channel and calls `router.refresh()` on change, so the
server re-renders with fresh data and there is a single source of truth.

Keep `initialData` stable by reference. `useRealtimeTable` synchronizes a changed `initialData`
reference into local state, so do not pass an inline array such as `initialData: []` from a
rendering component. Use a module-level empty array for signal-only subscriptions or pass stable
server data.

## Example

```ts
// src/hooks/use-realtime-shifts.ts (shape)
useRealtimeTable("shifts", orgId, () => router.refresh());
```

Available hooks: `use-realtime-shifts`, `use-realtime-checkin`, `use-realtime-payments`,
`use-realtime-notifications`, and the generic `use-realtime-table`.

For an empty signal-only subscription:

```tsx
const EMPTY_ROWS: never[] = [];

const changes = useRealtimePayments({ initialData: EMPTY_ROWS, orgId, maxBuffer: 1 });
```

See [Anti-pattern: Inline Initial Data for Realtime Hooks](../anti-patterns/inline-initial-data-for-realtime-hooks.md).

## Files Using This Pattern

- `src/hooks/use-realtime-*.ts` — the hooks
- Admin check-in and shift views

## Related

- [Feature: Shifts and Labor](../../intent/feature-shifts-and-labor.md)
- [Decision: Tech Stack](../../decisions/001-tech-stack.md)

## Status
- **Created**: 2026-07-29
- **Status**: Active
