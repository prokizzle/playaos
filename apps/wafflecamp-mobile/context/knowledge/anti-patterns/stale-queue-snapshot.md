# Anti-pattern: Persisting a stale queue after network work

## Wrong shape
Read the queue, await every request, then replace storage with the failures from that original snapshot. Also unsafe: dispatch later edits after an older edit fails, or discard a kind this app version does not understand.

## Why it fails
A concurrent enqueue can disappear when the old snapshot overwrites storage. A cleared queue can be restored by an old completion. A failed older edit replayed later can overwrite a newer successful edit. Removing an unknown kind silently loses the pending intent.

## Existing safer approach
The queue acknowledges each successful ID against the latest storage, uses generation checks and coalesced flushes, stops at the first failure, and retains unknown entries. Clearing storage cannot cancel an already dispatched request. These are regression-tested corrections, not a promise that account/backend reconciliation is complete.

## Evidence
- [Queue implementation](../../../lib/offline/mutation-queue.ts)
- [Queue regressions](../../../__tests__/lib/offline/mutation-queue.test.ts)

## Related
- [Decision: State/cache/offline](../../decisions/003-state-cache-and-offline.md)
- [Pattern: Offline replay](../patterns/offline-replay.md)

## Status
- **Created:** 2026-10-09 (Phase: Learn)
- **Status:** Active
- **Note:** Documented from existing implementation on the migration branch; not deployment evidence.
