# ADR-139: Camp consumer registry and reference camp templates

**Status**: Accepted; sections 2 and 3 amended by [ADR-141](141-public-core-repo-private-camp-repos.md)
**Date**: 2026-12-26
**Amends**: [ADR-120](120-camp-sites-in-the-workspace.md), [ADR-127](127-wafflecamp-mobile-workspace.md)

## Context

PlayaOS is being published as an open-source repository (AGPL-3.0). The public repository is built
from this private one by a history filter. The filter removes the real camp apps, which carry real
camp names, branding, domains and release configuration:

- `apps/wafflecamp`
- `apps/wafflecamp-mobile`
- `apps/brc-pickleball-club`
- `.github/workflows/mobile-release.yml` and `.github/workflows/mobile-detox-ios.yml`

Before this change, CI, local verify and several root tests named those apps directly. In a
checkout without them, `ci.yml` steps with `--fail-if-no-match` failed, the canonical-event
inventory reported missing reviewed exceptions as errors, and the camp-scope tests expected the
apps to exist. The public repository would also have had no example of how a camp builds its own
website or mobile app on PlayaOS.

## Decision

### 1. Camp consumer apps are discovered, not listed

Each camp consumer app declares itself in its own `package.json`:

```json
"playaos": { "campConsumer": { "scope": "site-template", "kind": "web" } }
```

`scripts/ci/camp-apps.mjs` reads `apps/*/package.json` and builds the registry from the markers it
finds. It rejects a malformed marker (bad or duplicate scope, `kind` other than `web` or `native`,
not `private: true`, not in the `@playa-os/*` namespace). It also derives which workspace packages
and which `../packages` or `../services` files each app consumes. That replaces the hand-kept
`CAMP_PACKAGE_CONSUMERS` and `CAMP_FILE_CONSUMERS` lists and their drift tests.

An app that is not on disk is not in the registry, so it selects nothing anywhere:

- `scripts/ci/camp-scope.mjs` returns `{core, camps: [...]}` and lists only present apps. A path
  under a missing camp app selects core.
- `scripts/ci/camp-suites.mjs` is the one runner for the `lint`, `typecheck`, `test`, `build` and
  `all` phases, driven by `CAMPS` and `CORE`. It also prints the `exclude-filters` for the core
  `pnpm -r typecheck`. `CAMPS=ALL` (the default and the fallback on any detection error) means
  every present camp app.
- `ci.yml` has one camp step per job instead of about 16 per-camp steps, and no longer names any
  camp app. `scripts/ci/local-verify.sh` uses the same runner.
- `camp-boundaries.test.mjs`, `scanner-tests.mjs` and the canonical-event inventory iterate over
  the discovered apps. A reviewed inventory exception under a missing app is a warning.

Adding a camp app is: create it under `apps/`, add the marker, keep it on `@playaos/*` contracts.
No CI file changes.

### 2. Two reference templates replace the camp apps publicly

| App | Package | Marker | What it is |
|---|---|---|---|
| `apps/camp-site-template` | `@playa-os/camp-site-template` | `site-template` / `web` | Next.js camp website: home, events and calendar, embedded apply form, member sign-in (OAuth with PKCE), a member dashboard for one event, and a small backend for the mobile template |
| `apps/camp-mobile-template` | `@playa-os/camp-mobile-template` | `mobile-template` / `native` | Expo Router app: member sign-in as a public PKCE client, events, and the member's profile and dashboard |

Both are private workspace packages that consume only published contracts (`@playaos/api-client`,
`@playaos/embed-sdk`, `@playaos/ui*`), the same boundary ADR-120 sets for camp apps and
`camp-boundaries.test.mjs` enforces. They ship as a fictional "Example Camp" configured by
environment variables, and a boundary test refuses real camp names inside them.

The mobile template does not call PlayaOS with an org API key, because a native app cannot keep a
secret, and the embed API (`/api/embed/v1`) has no events endpoint. It reads through a deployment of the
site template (`/api/app/v1/{camp,events,me,dashboard}`), sending the member's own access token. The
site verifies the token and the member's camp before it answers. This mirrors how the private
native companion uses its camp host.

The templates are linted, typechecked, tested and built in CI like any camp app. They have no
Vercel project, EAS project, release workflow, Sentry or analytics.

### 3. The real camp apps stay private

The three camp apps keep their code, domains, Vercel projects and release workflows in this private
repository, with their markers. They are not deleted here. The public repository is produced by the
filter; this repository is not made public.

### What does not change

- ADR-085's API boundary, ADR-086's member token and ADR-121's BRC identity stay in force.
- ADR-120's selection rules stay: camp-only changes check that app, shared contracts check every
  consumer, unknown paths and failed detection select everything.
- ADR-127's native release path is unchanged for the private companion.

## Consequences

- CI, local verify and root tests pass with or without the three camp apps. This was checked in a
  scratch checkout with the apps, both mobile workflows and the `react-native-calendars` patch
  removed.
- The public filter still has work this repository cannot do: regenerate `pnpm-lock.yaml`
  (`pnpm install --lockfile-only`), drop the unused `react-native-calendars` patch (pnpm 10 fails on
  an unused patch), and clean leftover camp names in prose and `.gitignore`.
- When shared paths change, CI now also builds two template apps, including an `expo export`.
- The `@playaos/*` packages are not on npm yet, so the templates use `workspace:*`. Their READMEs say
  how to move off it once the packages are published.

## What we considered and rejected

- **`hashFiles()` guards on each camp step.** The camp-scope test parser accepts only `env.X`
  conditions. Full runs default every camp output to true, so each `--fail-if-no-match` step would
  still fail when its app is missing. The public `ci.yml` would also still name the private apps.
- **Templates under `examples/`.** Outside `apps/` they would need their own selection and boundary
  rules. As camp consumer apps they reuse the existing ones.
- **The mobile template calling the embed API directly.** The embed API has no events endpoint, and
  adding one would widen a browser-facing API for one client.
- **Separate template repositories.** They would drift from the contracts they demonstrate, which
  is the problem ADR-120 removed.

## Related

- [Decision index](../../context/decisions/075-camp-consumer-registry.md)
- [ADR-120](120-camp-sites-in-the-workspace.md)
- [ADR-127](127-wafflecamp-mobile-workspace.md)
- [ADR-085](085-waffles-consumes-the-public-api.md)
- [ADR-086](086-api-member-token-alongside-org-key.md)
- [Feature: Camp websites](../../context/intent/feature-camp-websites.md)
- [Pattern: Camp consumer isolation](../../context/knowledge/patterns/camp-consumer-isolation.md)
