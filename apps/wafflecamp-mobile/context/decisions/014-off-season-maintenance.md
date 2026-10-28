# Decision: Off-season maintenance bridge

## Context
The web and installed mobile clients currently share an API host. The owner requested a
maintenance OTA before switching the web backend. Existing production builds have different
runtime fingerprints, so a current-main update cannot be assumed to reach older binaries.

## Decision
Use a JS-only root gate enabled by `EXPO_PUBLIC_MOBILE_MAINTENANCE_MODE=true` at bundle time.
The gate replaces authenticated routes and prevents mounting the offline replay and query
persistence providers. Preserve stored edits, sessions and cached data. Keep compatible OTA
checks available so a later maintenance-ending update can reload the app.

Publish only from a checkout matching the targeted binary's dependencies and native configuration;
verify its computed runtime fingerprint before delivery. Build records are not store-distribution
or device-acceptance evidence. Never force a runtime identifier onto an incompatible bundle.

The Waffles server independently supports `MOBILE_MAINTENANCE_MODE=true` for its member/admin
API routes. That response protects API traffic, not older clients' direct Supabase operations.
Do not claim the backend flip safe until installed-client checks and legacy-write ownership pass.

## Rationale
A bundle-level gate also blocks startup and replay offline, without depending on a new remote
service. Its rollback is a compatible OTA built with the flag disabled. A mandatory store-update
screen is deferred until the replacement binary is actually available.

## Alternatives Considered
An OTA from current main alone misses incompatible installed runtimes. An API maintenance response
alone does not cover direct legacy database writes. Retaining two permanent backend deployments
remains a fallback if the bridge cannot be verified.

## Outcomes
The normal-mode query provider remains outside Paper so portaled document previews retain
React Query context. Maintenance uses a non-persisting query provider and does not restore edits.
The screen scrolls for large text and exposes logged recovery failures as accessible alerts.
Recovery actions serialize reloads; maintenance skips notification route handlers while navigation is unavailable.

The main implementation passes 1,426 tests with unchanged coverage thresholds, TypeScript,
full lint and a maintenance-enabled iOS Hermes export. Its generated runtime matches build 133;
the historical bridge checkout matches builds 130–132. Device delivery verification is separate.
No production backend
flag change or retirement is authorized by the presence of the gate.

The 1.0.11 store release uses an explicit `store-maintenance` EAS profile inheriting production
settings and pinning the maintenance flag at bundle time. This prevents a later shared-environment
edit from silently producing an ungated release candidate. Submission and installed-device
acceptance are tracked separately from this configuration.

The maintenance website action uses the existing in-app browser helper. A handled native URL-open
failure was observed on physical iOS build 135; the helper avoids external URL dispatch for this
website journey. Browser failures still show a retryable alert without mounting camp routes.
The platform-specific cause of the recorded URL-open rejection is not established by telemetry.

## Related
- [Feature: Updates and failure recovery](../intent/feature-updates-and-recovery.md)
- [Feature: Offline camp use](../intent/feature-offline-use.md)
- [Decision: Verification and Expo release workflow](008-verification-and-release.md)

## Status
- **Created:** 2026-10-11 (Phase: Build)
- **Status:** Accepted
- **Note:** Owner requested the maintenance bridge; device acceptance remains required.
