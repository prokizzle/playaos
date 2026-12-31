# ADR-141: Public `playaos` is the main repo; camp apps return to private repos

**Status**: Accepted (migration not started)
**Date**: 2026-12-31
**Supersedes**: [ADR-120](120-camp-sites-in-the-workspace.md) and [ADR-127](127-wafflecamp-mobile-workspace.md), for where camp apps live
**Amends**: [ADR-139](139-camp-consumer-registry-and-reference-templates.md) sections 2 and 3

## Context

PlayaOS exists in two repositories. A private repository holds the core plus three real camp apps. `prokizzle/playaos` is public (AGPL-3.0) and is built from the private one by a history filter that removes those apps.

The two have already diverged. On 2026-12-31 the private repo had 18 commits the public one lacked, and public PRs #159 and #160 were not in the private one. The next export could overwrite them. Every outside contribution would need porting back by hand.

ADR-120 and ADR-127 brought the camp apps into the workspace in October because separate repositories and release PRs slowed coordinated API and UI changes. That cost is real. Commits on private `main` from 2026-11-05 to 2026-12-31:

| App | Commits | Also touched `api-client`, `react`, `ui*` or `services/api` |
|---|---|---|
| Camp site A | 32 | 16 |
| Camp site B | 14 | 8 |
| Camp mobile app | 9 | 3 |

The apps are otherwise separable. The two websites' only workspace dependencies are publishable `@playaos/*` packages, and the mobile app has none.

## Decision

1. **`prokizzle/playaos` becomes the only repository for the core.** Apps, services, database, domain packages, `@playaos/*` packages, reference templates and docs are developed there, in public. The private-to-public export stops.
2. **Each real camp app gets its own private repository**, reusing the one it was imported from. The workspace copy is the current source and replaces the older tree in each repository. Each repo owns its lockfile, CI, dependency updates and release workflows.
3. **Camp apps consume published npm versions of `@playaos/*`**, never `workspace:*` or a git dependency. The API boundary (ADR-085), member token (ADR-086) and ban on internal packages stay in force.
4. **Every core merge that changes a `@playaos/*` package publishes a prerelease** under a `next` dist-tag. A camp PR can then build against a core change without waiting for a stable release. Camp production deploys use stable versions.
5. **The reference templates stay in the core workspace** and act as the in-repo consumer check for contract changes. ADR-139's camp registry stays for them.
6. **The private repository is archived and stays private.**
7. **Security fixes are prepared privately** in a GitHub security advisory's private fork and disclosed when merged.

## Migration

Each step must finish before the next begins.

1. **Reconcile.** Freeze exports. Bring the private-only commits to `playaos`, without camp code or private references, and keep #159 and #160.
2. **Restore publishing.** The latest `publish-ui`, `publish-ui-kit` and `publish-api-client` runs in the private repository failed with `ENEEDAUTH`, so npm is behind:

   | Package | Repo | npm |
   |---|---|---|
   | `@playaos/api-client` | 1.0.0 | 0.59.0 |
   | `@playaos/ui` | 1.0.0 | 0.7.0 |
   | `@playaos/ui-default` | 1.0.0 | 0.2.0 |
   | `@playaos/ui-kit` | 1.0.0 | 0.3.0 |

   npm trusted publishing is bound to a repository, so register `prokizzle/playaos` for each package. Add `repository` fields, publish the current versions, then add the prerelease workflow.

   One workflow, `publish-packages.yml`, publishes both stable versions and `next` prereleases, so each package needs one registration. npm expires a registration that has not published within two days, so register just before the first run. `@playaos/mcp` keeps its own workflow, and `@playaos/sdk` has never been published.
3. **Move the camp apps one at a time**. For each:
   - Replace `workspace:*` with published versions and remove paths outside the app. Test configs that alias core source folders are a known case.
   - Carry over the root settings it relies on, including dependency overrides. For mobile, also the calendar patch, `.easignore`, the release and Detox workflows, and `EXPO_TOKEN`.
   - Verify a preview deployment, or an EAS build on a real device for mobile, before repointing the Vercel or EAS project. Keep the previous deployment for rollback.
4. **Prepare `playaos` for production.** Enable private vulnerability reporting, which `SECURITY.md` relies on. Require CI checks on `main`. Confirm fork PRs cannot read secrets or trigger preview deployments that have them.
5. **Repoint production.** Move the core Vercel projects, then the Supabase GitHub integration. Merges to `main` apply production migrations, so disconnect the private repository before connecting `playaos`, and first confirm that both migration directories match the versions recorded in production.
6. **Archive the private repository** once every deployment and open issue has a new home.

## Consequences

- Outside contributions merge directly, and there is one history and one issue tracker for the core.
- About half of recent camp-app commits would have needed a core PR, a publish and a camp PR. Prereleases shorten that wait but do not remove it.
- A core change can break a camp app without failing core CI. The templates catch part of this. Camp repos must run their own checks when they take a new version.
- API changes must stay backward compatible until every camp app has deployed. Repositories no longer hide that ordering.
- Core work is visible as soon as it is pushed. Camp names, member data and operational details must stay out of core commits, issues and PRs.
- Dependency updates and security floors are maintained in four repositories instead of one.

## What we considered and rejected

- **Keep the private repo as the main one.** Outside PRs need manual porting, and the drift above continues.
- **Shrink the private repository to a private workspace of the three camp apps.** It saves some shared configuration, but keeps three separately deployed apps on one lockfile and release flow. It would also keep a second core history in active use.
- **Split the core into several repositories.** Its packages change together: 91% of `api-client` commits since July also changed `services/api`. Splitting `embed-sdk` is a separate decision.
- **Git submodules or git dependencies for `@playaos/*`.** They skip the published contract that outside camps rely on.

## Open questions

- `@playaos/mcp` declares MIT but bundles AGPL core code. Settle its license before promoting it.
- Whether `embed-sdk` gets its own repository.

## Related

- [Decision index](../../context/decisions/077-public-core-private-camp-repos.md)
- [ADR-085](085-waffles-consumes-the-public-api.md)
- [ADR-086](086-api-member-token-alongside-org-key.md)
- [ADR-140](140-extracted-libraries-prokizzle-scope.md)
- [Feature: Camp websites](../../context/intent/feature-camp-websites.md)
