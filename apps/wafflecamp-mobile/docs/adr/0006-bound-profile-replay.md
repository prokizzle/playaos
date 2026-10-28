# ADR 0006: Bind profile API saves and offline replay

## Status
Accepted — 2026-10-09

## Context
Profile API reads and annual-target metadata are available on the migration branches. Legacy
queued mutations still carry legacy IDs and years. A delayed save must not inherit a new account,
backend, API host, or active camp year.

## Decision
New profile saves use one member profile PATCH, including attendance history. Capture the
API host, authenticated subject, verified profile ID, backend and server-selected year in a
versioned queue entry. Use the same executor for immediate and replayed writes. Before dispatch,
verify the session and current profile/backend; PATCH carries expected profile/backend values
that the server checks before writing. Preserve the captured year even when the active year changes.

Missing metadata prevents migration saves; do not infer it for old hosts. Legacy queue entries
remain legacy-shaped and are retained when the host reports PlayaOS. Unknown entries and
mismatches stop FIFO replay without acknowledgement. Sign-out/account-change cleanup retains
its existing behavior. The native OAuth foundation remains inactive.

## Alternatives
Silently translating old IDs/years, replaying against whichever account is now signed in, and
running a separate history write after queueing the profile would create incorrect or partial saves.
Clearing all existing queued work would lose user edits. These approaches are rejected.

## Consequences
The additive backend contract must deploy before these mobile saves. A mismatch leaves work
pending instead of reporting success. Already-dispatched requests cannot be cancelled by clearing
the queue. Installed-client/backend activation and native release remain separate verification gates.

## Related
- [Migration decision](../../context/decisions/009-migration-and-discovery-retirement.md)
- [Migration ledger](../migrations/playaos-mobile.md)
