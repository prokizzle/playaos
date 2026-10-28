# Decision: Existing migration boundary and discovery retirement

## Context
The current local migration branch contains work beyond the main baseline. Retiring city-wide discovery must preserve camp operations and older-client compatibility.

## Decision
[ADR 0006](../../docs/adr/0006-bound-profile-replay.md) records versioned profile API saves bound to host, subject, verified profile, backend and captured annual year. Migration mismatches retain pending entries and stop replay.

The branch removes Burn discovery/map/sync UI and keeps Home, Crew, Plan and Camp. Old discovery links show retirement guidance or select Camp. Startup removes only downloaded Burn collections and sync metadata; AsyncStorage favorites and offline camp state are preserved. Shared backend ingestion is not stopped.

A standalone native public OAuth client implements S256 PKCE, strict callback/state/age checks, separate secure keys, refresh coalescing, and logout generation protection. It is not wired to the production sign-in/auth-store/API client. Canonical credentials must not be sent to legacy direct queries.

Profile reads/preferences and queue replay-safety changes are implemented locally. Profile API attendance history and guarded expectations exist on separate backend branches; new mobile profile/annual/history saves now use the API. Versioned profile queue entries are bound; legacy identifier reconciliation, binding of other queued kinds and remaining member API parity are incomplete. The migration ledger is the detailed source of progress and deployment gates.

## Rationale
The accepted task scope retires duplicate city discovery while retaining camp operations. The public-client boundary follows the existing source/config comments and tests; activation is deliberately separate from client implementation.

## Alternatives Considered
Keeping the city-wide discovery feature was declined in the task context. Deleting all local app state would lose queued camp work, so cleanup is selective. Reusing the web confidential OAuth client or silently translating legacy identities is not the chosen native-client approach.

## Outcomes
Migration implementation has resumed. The mobile read model now preserves optional server-selected `profileYear` and `profileBackend` metadata. The companion route pins canonical reads to the active year and accepts an optional captured PATCH year. Missing metadata from older hosts remains missing. API profile save hooks and versioned replay are implemented locally and require the guarded write capability before dispatch; backend/native production activation remains separate.

Migration code exists locally but is not a completed backend cutover or production release. At adoption, migration implementation is paused for this documentation task. No PR/push/deployment/OTA or native release is performed by adoption.

## Evidence
- [docs/migrations/playaos-mobile.md](../../docs/migrations/playaos-mobile.md)
- [lib/auth/playaos.ts](../../lib/auth/playaos.ts)
- [lib/auth/playaos-config.ts](../../lib/auth/playaos-config.ts)
- [lib/retired-burn-cache.ts](../../lib/retired-burn-cache.ts)
- [app/(member)/burn/[type]/[uid].tsx](../../app/(member)/burn/[type]/[uid].tsx)
- [hooks/use-profile.ts](../../hooks/use-profile.ts)
- [lib/offline/mutation-queue.ts](../../lib/offline/mutation-queue.ts)

## Related
- [Project Intent](../intent/project-intent.md)
- [Feature: Member profiles and crew directory](../intent/feature-profiles-and-directory.md)
- [Feature: Offline camp use](../intent/feature-offline-use.md)
- [Feature: App navigation and appearance](../intent/feature-appearance-and-navigation.md)

- [Knowledge: Project structure](../knowledge/project-structure.md)

## Status
- **Created:** 2026-10-09 (Phase: Intent)
- **Status:** Accepted
- **Note:** Documented from current code/configuration; inferred rationale is labeled. Documentation date is not the original choice date.

## Workspace preservation

[Workspace import](016-workspace-import.md) retains the existing API migration, offline guards and Burn retirement from source main 9f1da34. It does not resume backend activation or publish a native release.
