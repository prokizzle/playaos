# Pattern: Realtime Updates

## Description

Live-updating views subscribe to Supabase Realtime channels and refresh the server-rendered tree
rather than maintaining a parallel client-side cache.

## When to Use

Views where several people act at once — check-in, shift signup, payments, notifications.

## Pattern

A `use-realtime-*` hook subscribes to a channel and calls `router.refresh()` on change, so the
server re-renders with fresh data and there is a single source of truth.

## Example

```ts
// src/hooks/use-realtime-shifts.ts (shape)
useRealtimeTable("shifts", orgId, () => router.refresh());
```

Available hooks: `use-realtime-shifts`, `use-realtime-checkin`, `use-realtime-payments`,
`use-realtime-notifications`, and the generic `use-realtime-table`.

## Files Using This Pattern

- `src/hooks/use-realtime-*.ts` — the hooks
- Admin check-in and shift views

## Related

- [Feature: Shifts and Labor](../../intent/feature-shifts-and-labor.md)
- [Decision: Tech Stack](../../decisions/001-tech-stack.md)

## Status
- **Created**: 2026-07-29
- **Status**: Active
