# ADR-140: Extracted open-source libraries live in their own repos

**Status**: Accepted
**Date**: 2026-12-27
**Context**: PlayaOS contains infrastructure and document code that is useful outside a camp portal: an RLS policy snapshot and lint, a pg_cron-to-HTTP job runner with leases, a waiver/contract builder with signed-PDF output, and third-party API clients. The owner wants these published as standalone libraries to grow a personal open-source presence. The repo is AGPL-3.0, and the existing publishable packages are the PlayaOS-branded `@playaos/*` SDK and UI kit. A candidate review (54 candidates, checked for coupling and npm prior art) picked the libraries below.

## Decision

1. **Own repository.** Each extracted library lives in its own GitHub repository, `github.com/prokizzle/<name>`, with its own CI, issues, releases and README. It is not a workspace package in this monorepo. A library has to stand on its own to be credible to outside users, and a separate repo makes that true from the first commit rather than after a later split.
2. **Scope.** Libraries publish to npm as `@prokizzle/<name>`. `prokizzle` is an npm org owned by the owner's npm account. `@playaos/*` stays for the PlayaOS SDK and UI surface.
3. **License.** Every library is **MIT**, with its own `LICENSE`. AGPL would block adoption in commercial services, which is most of a library's audience. Code is relicensed only where the owner holds the copyright for every line moved.
4. **How PlayaOS consumes a library.** As an ordinary npm dependency on a published version, added to the consuming package's `package.json`. PlayaOS-specific configuration (allowlists, table names, branding, domain types) stays in the consuming PlayaOS package and is passed in; the library knows nothing about PlayaOS. Adding each dependency follows the usual dependency review.
5. **Extraction steps per library.**
   1. Create the repo and move the code there, rewritten to the library's generic API, with its tests.
   2. Publish a first version from that repo (npm trusted publishing with provenance).
   3. In one PlayaOS PR, add the dependency, replace the in-repo code with calls to it, and delete the moved code.
   History is not carried over: the moved files are rewritten to a new API, and the PlayaOS history stays in the AGPL repo.
6. **Changes after extraction.** A fix lands in the library repo first, then PlayaOS bumps the version. PlayaOS does not patch a library in place; a temporary `pnpm patch` is allowed only with a linked upstream issue.

### Planned libraries, in order

| Library | Source in PlayaOS today |
|---|---|
| `pg-rls-snapshot` | Done: 0.1.0 published, consumed by `pnpm rls:snapshot` and `rls-policy-audit.test.ts` |
| `signable` (document/waiver kit) | Done: 0.1.0 published. `portal-data` waiver schema, placeholders, contract HTML and signed PDFs, and the portal signature pad, renderer and waiver-builder reducer and AI tools are thin wrappers over it. `apps/wafflecamp` uses it for contract HTML, letterhead and signed PDFs; its signature pad is a different implementation and stays. |
| `pg-cron-http-jobs` | **Adopted** (`@prokizzle/pg-cron-http-jobs`). `packages/db/src/scheduled-job-runs.ts` (lease and ledger) and `services/api/src/middleware/scheduled-job-key.ts` (bearer check) now call it. PlayaOS keeps its own route, job registry, `_invoke_scheduled_job()` and `cron_scheduled_job_alerts()`, which carry email-retry rules the library leaves out. |
| `givebutter-sdk` | **Adopted** (`@prokizzle/givebutter-sdk`). The portal-data `GivebutterClient` and portal-infra `createGivebutterClient` keep their interfaces and schemas but send every request through the SDK (retries, timeout, classified errors); the webhook signature check uses its constant-time `verifyWebhookSignature`. `provisionGivebutterWebhook` stays in PlayaOS until the SDK's `ensureWebhook` matches its 13 hardened cases. The wafflecamp `GivebutterClient` does the same: its schemas, read-only guard, logging and error codes stay, and its transport is the SDK's. |
| `playa-data` (Burning Man API client) | **Adopted** (`@prokizzle/playa-data`). `packages/shared/src/playa.ts` keeps `fetchPlayaResource`, `fetchPlayaRecord`, `BurningManApiError` and its messages, over the library's client and cache. The Burning Man Project API terms forbid "Burning Man" or "Black Rock City" in the name and require an unaffiliated disclaimer; the README carries it. `@playaos/mcp` bundles it, so the published package still declares no dependencies. |

This table is a plan, not a commitment to ship all of them.

## Consequences

- A change that spans PlayaOS and a library takes two PRs and a release in between. That is the cost of a library that stands on its own.
- The `@playaos/*` / `@playa-os/*` namespace rule and its test are unchanged: no `@prokizzle/*` package appears in this workspace.
- Extracted code becomes MIT. Anyone, including competitors, can use it in closed products; the PlayaOS application code that consumes it stays AGPL.
- Each library repo needs a trusted-publisher entry on npmjs.com before its first publish.
