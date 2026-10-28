# ADR 0007: Manual recovery of pending edits

## Status
Accepted — 2026-10-09

## Context
Legacy queued identifiers cannot be safely translated to the new backend. Failed FIFO replay
retains edits, but the existing banner hides pending work while online.

## Decision
Expose pending work in the root sync gate, including online. A review dialog outside onboarding
routes offers a user-initiated JSON export, retry, and confirmed removal of individual entries.
Export preserves original payloads and unknown kinds. Never infer replacement identifiers.
Selective removal waits for active replay and reads latest storage, preserving concurrent edits.
Retry uses the existing guarded executor. Existing sign-out/account-change clearing remains;
the dialog explains that members must export before signing out.

## Alternatives
Automatic translation lacks reliable ID mappings. Bulk removal would lose unrelated work.
A member-only route can be hidden behind onboarding, so recovery belongs in the root gate.

## Consequences
Members can keep a copy and re-enter blocked edits before removing them. Export can contain
personal details and is shared only through an explicit native share action. This does not activate
native OAuth or establish backend deployment or device compatibility.

## Related
- [Offline decision](../../context/decisions/003-state-cache-and-offline.md)
- [Bound profile replay](0006-bound-profile-replay.md)
