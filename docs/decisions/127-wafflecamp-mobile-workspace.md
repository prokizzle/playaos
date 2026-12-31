# ADR-127: Wafflecamp mobile in the PlayaOS workspace

**Status**: Superseded by [ADR-141](141-public-core-repo-private-camp-repos.md) for where the app lives; applies until it moves. Originally accepted: owner requested the import after PR #2193 merged.
**Date**: 2026-10-27

## Decision

Import the current remote `prokizzle/wafflecamp-mobile` main at `9f1da349d8ee704a5478eb39e9bd98139c491d97` into `apps/wafflecamp-mobile` as private `@playa-os/wafflecamp-mobile`. Preserve filtered path history and file provenance in `source-import.json`. Keep the original repository, its stale local main checkout and unrelated untracked files untouched. Remove environment/credential files, machine agent configuration, local screenshots and generated output from imported history; preserve public Fastlane store assets. Private reviewer metadata is excluded. Round2 found an exposed password missed by the initial scanner; clean its copies from filtered source history, replace the feature/tag ancestry, and revoke account access independently. Protected PlayaOS main history remains unchanged.

Publish the filtered history under the annotated tag `imports/wafflecamp-mobile-9f1da34`. The repository's normal squash merge retains the imported tree and provenance, while that tag keeps the 508 filtered source commits reachable. Main's first-parent history remains the squash import; inspect earlier mobile changes from the tag or original source repository.

The initial local snapshot e889fac was eight commits behind remote and was discarded before publication. The import must retain the remote’s member API migration, guarded offline writes, native PKCE client scaffolding, Home changes, Burn discovery/sync retirement and maintenance website handoff. Do not reintroduce removed sync code or treat existing implementation as production acceptance. Native OAuth remains inactive according to the source migration ledger; import neither enables it nor changes backend/environment flags.

This is a repository/tooling migration. Preserve application code, assets, stored edits, auth callbacks, Expo project/store identity, deep-link scheme, EAS profiles/channels, maintenance flags, updates URL and fingerprint runtime policy. No source database, provider, DNS, EAS project, installed binary or deployed release is changed.

Review-requested hardening may correct existing defects with regression coverage. Record those intentional differences in `source-import.json` rather than changing its historical source hashes; the import tag retains the original baseline. This does not authorize native authentication activation or a backend cutover.

Use the root pnpm lockfile and existing isolated linker. Existing web consumers retain React 19.3.0; native keeps Expo’s React 19.2.3 and React Native 0.86.3. Remove blanket React/ReactDOM overrides that would replace the native renderer’s pin. Preserve root security-floor overrides and verify existing importer versions do not change. Start direct native dependencies from the source npm lock, align the test renderer with native React, declare the source-installed Zod 3 dependency explicitly, and apply SDK 57 patch updates required by the existing online Expo gate. Record every resulting dependency adaptation. The retired Legend State dependency/adapter must not return merely to match the stale local source.

Move the active calendar patch into root pnpm patchedDependencies. The old UI-lib 8.3.4 patch remains historical and must not be applied to UI-lib 9.1.3. Remove the undeclared npx patch-package postinstall and competing npm lock/config. EAS, local development and CI share pnpm’s patch/resolution graph.

Keep Metro’s Sentry/Expo configuration and built-in workspace resolution. Native aliases, mocks and formatting stay app-local. Exclude mobile from root Vitest/Biome; add explicit typecheck/build/check scripts and mobile CI selection. Mobile-only edits check mobile; shared/unknown paths conservatively check all consumers. CI retains coverage and online Expo validation, exports all platforms, and publishes nothing.

Port release and Detox workflows to root with app-local commands and root installation. Release dispatch is manual until native/device acceptance and repository credentials are verified. Preserve EAS project credentials in place; configure this repository’s EXPO_TOKEN separately. EAS reads `.easignore` from Git root, so exclusions live there and protect secrets/generated output across workspaces. Clean iOS prebuild generates Waffles.xcodeproj; Detox’s stale WaffleCamp paths must match the current generated target.

The manual iOS smoke workflow needs hosted macOS/Xcode. Exempt only that workflow from the self-hosted runner guard; CI verifies its sole trigger is manual dispatch and its sole job uses the expected macOS runner. Automatic CI stays self-hosted.

Repository/path/lock changes can change fingerprints. Preserve compatibility protection; verify a native build and real devices before publication. JS/Hermes exports, tests and prebuild are distinct from signed native compilation, production OAuth verification and device adoption.

## Alternatives and rollback

- A separate repository preserves coordinated-change friction.
- Importing stale local main would undo already-merged source work.
- Unfiltered history/local environments bring unrelated configuration and credentials.
- Independent npm locking and patch-package would create competing dependency graphs.
- Forcing native React to the web version or combining import with backend activation conflates independent migrations.

The original repository and deployed releases remain the rollback path until a separately authorized release. Reverting source import does not delete installed data, change the EAS project, unfreeze a database or reverse backend migration. Do not archive/delete the source repository here.

## Related

- [Workspace decision](120-camp-sites-in-the-workspace.md)
- [ADR-139: Camp consumer registry](139-camp-consumer-registry-and-reference-templates.md) — the mobile CI steps now run through the shared camp runner; the release workflows are unchanged
- [Feature: Camp websites and native companion](../../context/intent/feature-camp-websites.md)
- [Pattern: Camp consumer isolation](../../context/knowledge/patterns/camp-consumer-isolation.md)
- [Decision index](../../context/decisions/064-wafflecamp-mobile-workspace.md)
- [Mobile intent](../../apps/wafflecamp-mobile/context/intent/project-intent.md)
- [Mobile migration ledger](../../apps/wafflecamp-mobile/docs/migrations/playaos-mobile.md)
- [Expo monorepos](https://docs.expo.dev/guides/monorepos/)
- [EAS setup](https://docs.expo.dev/build-reference/build-with-monorepos/)
- [EAS archive exclusions](https://docs.expo.dev/build-reference/easignore/)
- Beads: `playa-ql9v5`

## Review security outcome

[Native client security boundaries](../../apps/wafflecamp-mobile/context/decisions/017-client-security-boundaries.md) records trusted role sources, legacy Supabase PKCE/S256 (including native randomness and verifier recovery), minimized Sentry payloads and Android backup exclusion. These are explicit source adaptations with regression coverage; the original snapshot remains in the import tag. Backend/canonical auth activation and native release acceptance remain separate.

Deep-link role enforcement now prevents applicants from mounting native member routes. Canonical Wafflecamp member API access independently requires verified membership, with explicit application/account exceptions; server authorization does not rely on native routing.
