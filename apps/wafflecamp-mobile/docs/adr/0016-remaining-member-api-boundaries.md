# ADR 0016: Remaining member API boundaries

Status: accepted — 2026-10-12

## Context
Packing, dues preparation, directory filter helpers and shelter deletion still access legacy
storage directly. Packing statuses can be saved offline; existing queue identifiers cannot be
translated to canonical identities.

## Decision
Use the authenticated companion member API for these live boundaries, without activating native
OAuth or changing the API host. Packing reads expose server year and versioned writeContext;
new status edits bind the authenticated subject, API host, profile, backend and captured year.
Replay verifies that binding and sends the same context to the server. Stale-year writes are rejected during replay preflight and retained for reconciliation. The
server also passes the captured year into its setter, preventing retargeting if the active year
changes after preflight. Personal additions belong to the account rather than a canonical year row.
Legacy queued entries retain their original payloads and guarded legacy replay/export path.

Use account/host-scoped cache keys, opaque API item identifiers and server-owned categories/year.
Do not fall back to direct storage when a server contract is unavailable. Personal-item creation,
deletion and status edits remain online-only; only existing shared-item status supports queuing.

## Alternatives
Reusing legacy identifiers or device years would cross backend/account boundaries. Silently
rewriting delayed status edits to the active year would change their meaning. Neither is safe.

## Consequences
Companion guarded contracts must deploy before adoption. Missing metadata blocks new writes;
queue export and reconciliation remain available. This does not prove device adoption or cutover.
