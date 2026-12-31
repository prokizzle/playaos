# ADR-120: Camp websites in the PlayaOS workspace

**Status**: Superseded by [ADR-141](141-public-core-repo-private-camp-repos.md) for where camp apps live; applies until each app moves. Originally accepted: owner approved consolidating both sites.
**Date**: 2026-10-22
**Context**: Wafflecamp maintenance and BRC portal development require coordinated API, UI-kit and consuming-site changes. Separate repositories and release PRs slow that work.

## Decision

Import the tracked deployable source, tests and project documentation of `prokizzle/waffles-admin` and `prokizzle/brcpickleballclub-com` into `apps/wafflecamp` and `apps/brc-pickleball-club`. Record source commit and file provenance. Keep original repositories and deployed rollback artifacts; do not archive/delete them as part of import. Exclude local secrets, agent runtime configuration, generated coverage/build output, operational spreadsheets and unrelated archives.

Use private workspace app names `@playa-os/wafflecamp` and `@playa-os/brc-pickleball-club`. Consume the published-scope API client and UI packages through `workspace:*`; data still crosses authenticated REST and OAuth contracts. Do not introduce imports of internal DB/domain packages. This supersedes only ADR-085's separate-repository and npm-install-location choices; ADR-085's API boundary and ADR-086's member authorization remain in force.

Retain each app's branding, routes, environment, domain and Vercel project. Import is a repository/deployment change, not a portal redesign, database migration or external-integration replacement. Validate local builds and previews before switching existing project Git/root-directory settings. Preserve existing production aliases until a verified deployment is promoted; retain the prior project settings and deployment IDs for rollback.

Isolate app-specific alias/test/lint configurations. Root tests and root TypeScript must not accidentally resolve a camp site's `@/` imports into PlayaOS's root/portal source. Add typecheck scripts so workspace checks cover both new packages. Keep app-specific dependency majors when required; root security floors and React/Next compatibility remain enforced.

CI recognizes changes confined to either camp app. All other paths conservatively select the core suite and both camp consumers, including shared-package and HTTP API/auth contracts. A camp-only change checks that app without rebuilding unrelated apps; accompanying documentation/Context Mesh edits do not broaden that selection. Shared API/UI and global configuration changes check their consumers; unknown changes and failed change detection fall back to full validation. Required check names remain stable and report success only after the selected checks complete. Test the selector against renames, shared contracts and conservative fallbacks. Finer dependency-graph selection is deferred until justified by measured CI cost.

## Rationale

One PR can update a contract and its branded consumers, while separate deployments and API boundaries preserve tenancy and independently branded experiences. Scoped context keeps the added code useful without requiring every task to read every app.

## Compatibility notes

BRC uses the shared UI package’s TanStack v9 legacy table adapter. The UI package explicitly declares its table development dependencies at the workspace’s 9.2.4 version so generated declarations do not resolve a separate, incompatible auto-installed peer. Public peer ranges are preserved. Its availability count and application-event labels follow the current API client contract. ESLint and `@eslint/eslintrc` retain their supported, security-patched Ajv 6.14 line through parent-specific overrides; the general Ajv 8 security floor remains unchanged for other consumers. [ESLint’s release notes](https://eslint.org/blog/2026/03/eslint-v9.39.4-released/) document the patched Ajv 6.14 dependency.

BRC’s existing browser Sentry initialization moves to Next.js’s `instrumentation-client.ts` entrypoint (the convention in [ADR-034](034-auth-app-sentry-instrumentation.md)); its source rename is recorded in the provenance manifest. Wafflecamp’s unsupported standalone Docker command is removed while its old container files remain historical reference. Workspace pnpm development is the supported path.

## Consequences

- Add two deployable apps and their local context; the existing configurable camp portal remains available.
- The import pins known source commits and leaves old working trees, Git history and unrelated local edits untouched.
- Separate deployments still require backward-compatible contracts and release sequencing.
- Wafflecamp retains frozen legacy code/fixtures where existing guards require them; this does not authorize reactivating legacy Supabase access or operational jobs.
- BRC's existing portal/integrations are preserved for subsequent development; importing them does not certify a new auth or integration cutover.

## What we considered and rejected

- Keeping polyrepos preserves the coordination problem the owner wants removed.
- Importing internal domain/DB packages into camp clients would undo the accepted authorization boundary.
- Combining the import with portal redesign or destructive legacy cleanup would make preservation and rollback harder to verify.
- Copying independent root workflows/hooks/lockfiles would create competing workspace owners and repeated checks.

## Outcomes — camp-only test dependencies

BRC unit tests now consume shared public UI entry points. A BRC-only CI job
must build the app's workspace dependencies before testing, matching the existing
Wafflecamp-only path. Core runs already build all workspace packages. Do not rely
on a prior runner's ignored dist output or another job's build; clean jobs must
resolve the same published entry points as production consumers.

## Update — camp consumer registry (2026-12-26)

[ADR-139](139-camp-consumer-registry-and-reference-templates.md) keeps these selection rules but discovers camp apps from a `package.json` marker instead of naming them in CI. An absent camp app selects nothing, and two reference templates (`apps/camp-site-template`, `apps/camp-mobile-template`) are camp consumers under the same boundary.

## Related

- [ADR-139](139-camp-consumer-registry-and-reference-templates.md)
- [ADR-085](085-waffles-consumes-the-public-api.md)
- [ADR-086](086-api-member-token-alongside-org-key.md)
- [Decision: Camp sites](../../context/decisions/046-camp-sites-workspace.md)
- [Feature: Camp websites](../../context/intent/feature-camp-websites.md)
- Beads: `playa-17o`
