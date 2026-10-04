# Anti-pattern: Inline Initial Data for Realtime Hooks

## Wrong

```tsx
const rows = useRealtimeNotifications({ initialData: [], orgId });
```

## Why It Breaks

`useRealtimeTable` treats a new `initialData` reference as updated server data and copies it into
state. An inline array is new on every render, so that state update causes another render and
another state update. React reports “Maximum update depth exceeded”; App Router navigations can
remain on the old route while the client is stuck in the render loop.

## Fix

Use a stable module-level array for empty signal-only subscriptions, or pass stable server data:

```tsx
const EMPTY_ROWS: never[] = [];

const rows = useRealtimeNotifications({ initialData: EMPTY_ROWS, orgId });
```

See [Pattern: Realtime Updates](../patterns/realtime-updates.md).
