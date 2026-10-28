# Pattern: Optimistic update with cache rollback

## Description
Capture the previous query result, apply the local change, and restore it on mutation failure.

## When to Use
Updating packing item status through the existing mutation hook.

## Pattern
Cancel a racing fetch, save the previous result, clone the changed collection, and return rollback context. Restore that context in onError. A queued save remains visibly pending; confirmed online success invalidates the server query.

## Example
Excerpt from [hooks/use-packing.ts](../../../hooks/use-packing.ts):

```typescript
    onMutate: async ({ itemId, status }) => {
      const queryKey = queryKeys.packing(userId);
      await queryClient.cancelQueries({ queryKey });

      const previous = queryClient.getQueryData<PackingListResponse>(queryKey);

      if (previous) {
        const updated = new Map(previous.memberStatuses);
        updated.set(itemId, { itemId, status });
        queryClient.setQueryData<PackingListResponse>(queryKey, {
          ...previous,
          memberStatuses: updated,
        });
      }

      return { previous };
    },
    onError: (_err, _vars, context) => {
      if (context?.previous) {
        queryClient.setQueryData(queryKeys.packing(userId), context.previous);
      }
    },
```

## Files Using This Pattern
- [hooks/use-packing.ts](../../../hooks/use-packing.ts)
- [lib/services/packing.ts](../../../lib/services/packing.ts)
- [lib/query-keys.ts](../../../lib/query-keys.ts)

## Related
- [Decision: Server cache, local state, and offline replay](../../decisions/003-state-cache-and-offline.md)
- [Feature: Packing lists](../../intent/feature-packing.md)

## Status
- **Created:** 2026-10-09 (Phase: Learn)
- **Status:** Active
- **Note:** Examples are verbatim excerpts of the existing source, not new implementations.
