# Decision: Verification and Expo release workflow

## Context
Native compatibility and production delivery differ from JS correctness. Existing workflows can publish production artifacts when main is updated.

## Decision
Run Vitest in jsdom with native-module mocks, Biome, strict TypeScript, and Expo dependency compatibility checks. CI runs coverage with thresholds of 93% statements, 95% lines, 90% branches and 90% functions. Expo install --check is blocking; Expo Doctor is advisory. Maestro and Detox provide device-flow tooling; not every declared script has a current flow.

app.json uses runtimeVersion fingerprint policy. EAS has development, simulator, preview and production channels. Main pushes trigger the OTA workflow unless build-requiring files changed; native/config/dependency changes trigger production binary builds. Neither workflow has a documentation-only exemption, so even a docs merge can publish an OTA. Native production build triggering uses --no-wait and is not completion evidence.

Use local npx expo export --platform ios for Hermes bundle validation when JS changes warrant it. It is not a native binary/device/provider test. There is no npm build script. Existing migration authorization does not automatically claim a release happened.

## Rationale
CI comments explicitly separate hard dependency compatibility checks from advisory doctor findings. Runtime fingerprint and delivery routing are read from configuration, not inferred from outdated README versions.

## Alternatives Considered
Maestro and Detox coexist. Historical choices among test runners or OTA policies are not documented; this page records current configuration rather than endorsing a new release design.

## Outcomes
Dependency review on 2026-10-12 rejected datetimepicker 9.2.1 because Expo 57 expects 9.1.0.
The grouped update retains that pin and aligns newly recommended Expo 57 patches before review.
Dependency/native changes use the existing binary-build workflow; compatible maintenance OTAs for
older fingerprints remain independent. Passing JS checks does not certify the new native binary.

Storage and auth-button unit tests isolate the logger instead of importing the real native telemetry
SDK during a timed test. The directory migration exposed cold-import timeouts under concurrent
checks; verification keeps the original timeouts and coverage thresholds.

Testing and release workflows exist; the current adoption performs no publishing or production change. Build/test results must be reported independently of runtime acceptance.

## Evidence
- [vitest.config.ts](../../vitest.config.ts)
- [.github/workflows/ci.yml](../../../../.github/workflows/ci.yml)
- [.github/workflows/expo-ota-production.yml](../../../../.github/workflows/mobile-release.yml)
- [.github/workflows/expo-production-build.yml](../../../../.github/workflows/mobile-release.yml)
- [.github/workflows/detox-ios.yml](../../../../.github/workflows/mobile-detox-ios.yml)
- [eas.json](../../eas.json)
- [app.json](../../app.json)

## Related
- [Project Intent](../intent/project-intent.md)
- [Feature: Updates and failure recovery](../intent/feature-updates-and-recovery.md)

- [Knowledge: Project structure](../knowledge/project-structure.md)

- [Pattern: Classify expected errors and report actionable faults](../knowledge/patterns/error-reporting.md)

## Status
- **Created:** 2026-10-09 (Phase: Intent)
- **Status:** Accepted
- **Note:** Documented from current code/configuration; inferred rationale is labeled. Documentation date is not the original choice date.

## Workspace outcome — 2026-10-27

[Workspace import](016-workspace-import.md) supersedes the standalone install/publishing ownership above. Root pnpm/CI own validation; app scripts add typecheck and all-platform export. Release and Detox workflows at Git root are manual during import. Existing coverage thresholds, online Expo validation and release/device distinctions remain in force.

The imported manual iOS job explicitly prepares Detox and XCUITest caches and installs AppleSimUtils, with a read-only repository token. Fresh-install smoke checks welcome; the Maestro member sign-out flow navigates Camp → Settings and requires welcome after confirmation. Native/macOS execution remains a separate manual acceptance gate.

## Detox wait ordering — 2026-10-28

Await the welcome-screen check before attempting the member-shell fallback. Pinned Detox rejects overlapping native interactions, so Promise.any is unsuitable here. A Vitest harness executes the actual smoke callback and verifies first-screen success, deferred fallback ordering and failure when both screens are absent. This is a regression for scheduling, not a macOS/device smoke execution.

## Offline dependency check — 2026-11-12

`check:expo` now runs `EXPO_OFFLINE=1 expo install --check` (playa-0i3qp.11.125). This replaces the online Expo validation named in the workspace outcome above. The online check compared installed versions against Expo's live versions API. That target moves whenever Expo publishes a patch, so main went red with no repo change. Offline, `@expo/cli` reads its expected ranges from the installed `expo` package's `bundledNativeModules.json`. That file changes only when this repo bumps `expo`.

The check stays blocking and still fails when an installed package falls outside the installed SDK's range. It no longer reports an `expo` patch newer than the installed one, nor the remote range overrides Expo can publish between SDK patches. Upgrading to the newest compatible patches is a separate dependency change.
