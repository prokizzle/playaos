# Pattern: Offline acknowledgement and replay generations

## Description
Replay a captured queue in order while acknowledging against current storage and guarding cleared/replacement generations.

## When to Use
Changing queued mutation execution or reconnect handling.

## Pattern
Do not persist the original snapshot after network awaits. Remove each acknowledged ID from the latest queue, check the epoch before dispatch and after completion, and stop at the first error. Unknown kinds throw and remain queued. Already-dispatched network work cannot be canceled by clearing storage; legacy IDs/years remain unchanged until explicit reconciliation. Legacy preflight refuses replay under PlayaOS, preserving entries. New profile edits use a separate versioned kind and a bound executor that checks generation again before PATCH.

## Example
Excerpt from [lib/offline/mutation-queue.ts](../../../lib/offline/mutation-queue.ts):

```typescript
  for (const mutation of queue) {
    if (epoch !== queueEpoch) break;
    try {
      await runMutation(mutation, epoch);
      if (epoch !== queueEpoch) break;
      processed += 1;
      // Persist each acknowledgement against the latest queue, including edits added while awaiting.
      writeQueue(readQueue().filter((entry) => entry.id !== mutation.id));
    } catch (error) {
      if (epoch !== queueEpoch) break;
      logger.captureException(error, {
        context: 'offline-mutation-flush',
        mutationKind: mutation.kind,
      });
      // Preserve ordering: replaying newer edits before a failed older edit can overwrite them on retry.
      break;
    }
  }
```

Individual recovery removal waits for replay acknowledgement, then reads current storage.
Excerpt from [lib/offline/mutation-queue.ts](../../../lib/offline/mutation-queue.ts):

```typescript
export async function discardOfflineMutation(id: string): Promise<boolean> {
  // Let replay acknowledge dispatched work before removing another entry.
  while (flushInFlight) await flushInFlight;
  const queue = readQueue();
  const remaining = queue.filter((entry) => entry.id !== id);
  if (remaining.length === queue.length) return false;
  writeQueue(remaining);
  return true;
}
```

## Files Using This Pattern
- [lib/offline/mutation-queue.ts](../../../lib/offline/mutation-queue.ts)
- [hooks/use-offline-sync.ts](../../../hooks/use-offline-sync.ts)
- [__tests__/lib/offline/mutation-queue.test.ts](../../../__tests__/lib/offline/mutation-queue.test.ts)

## Related
- [Decision: Server cache, local state, and offline replay](../../decisions/003-state-cache-and-offline.md)
- [Feature: Packing lists](../../intent/feature-packing.md)
- [Feature: Shelter coordination](../../intent/feature-shelter.md)
- [Feature: Offline camp use](../../intent/feature-offline-use.md)

- [Anti-pattern: Stale queue snapshot](../anti-patterns/stale-queue-snapshot.md)

## Status
- **Created:** 2026-10-09 (Phase: Learn)
- **Status:** Active
- **Note:** Examples are verbatim excerpts of the existing source, not new implementations.

## Persisted actor context

Subject-scoped bike/shift/shelter requests use [mutation context](../../../lib/offline/mutation-context.ts) captured before the first connectivity await. Persist the original subject/API/auth-project context; missing ownership is not proof of the current account. Replay and bearer refresh both validate the subject, and the API checks the queue epoch after credential awaits. [Cold-restart integration tests](../../../__tests__/lib/offline/mutation-identity.test.ts) run the real queue and API client with isolated storage/auth/fetch, including a replacement refresh token. Legacy IDs are never reinterpreted for another backend.

New subject-scoped entries use `-v1` kind discriminators so older clients retain rather than dispatch them. Unversioned subject-scoped entries remain exportable but require reconciliation; replay never backfills an owner.
