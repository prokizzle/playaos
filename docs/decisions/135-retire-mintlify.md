# ADR-135: Retire Mintlify

- Status: Accepted
- Date: 2026-12-09
- Supersedes: the Mintlify navigation and validation parts of ADR-099

## Context

ADR-100 moved the published developer documentation to `/docs` in the root app (Fumadocs). The `@playa-os/docs` workspace package only kept `mintlify validate` alive, and it pulled a large transitive tree (`extract-zip`, a zod 3 chain, `glob` 7) that produced `pnpm audit` findings with no product value.

## Decision

Remove `apps/docs` as a workspace package: delete its `package.json`, `mint.json` and `.mintignore`, and the CI and `local-verify` step `pnpm --filter @playa-os/docs build`. Keep the generated artifacts other code reads in `apps/docs/` (`openapi.json`, `embed-openapi.json`, the MDX pages, `sdks/`, `api-reference/`).

`scripts/generate-docs.ts` no longer generates or checks `mint.json`. `pnpm generate:docs --check` still checks the API reference pages, resource and scope tables, and the shared developer-setup prompt blocks.

## Consequences

- No exemption remains in `no-untypechecked-packages.test.ts`.
- `docs.playaos.app` (Mintlify) is not revived by this repo; the app at `/docs` is the only publication path.
