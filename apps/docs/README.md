# Developer documentation

The published developer docs now live at `/docs` in the root PlayaOS Next.js app. The root build generates its interactive OpenAPI pages from this directory's `openapi.json` with Fumadocs. This directory is not a workspace package: it holds the exported OpenAPI specs and generated MDX that other code reads. Mintlify was retired (ADR-135).

## Update and validate

After changing an API contract, run `pnpm build:packages`, `pnpm export-openapi`, then `pnpm generate:docs` from the repository root. Commit the spec, generated API pages, resource table and scope table together. The generator preserves the original six API page URLs.

`pnpm export-openapi --check` checks the spec against the router; `pnpm generate:docs --check` checks generated reference/scopes and shared prompt sections without writing. CI runs both. Scope descriptions live in the generator and new scopes without a description fail the check.

Developer instructions originate in `packages/shared/src/developer-setup.ts`; generated sections in the quickstart and `public/skills/playaos-sdk-setup.md` use the same text as the marketing/platform prompt. Keep personal MCP setup separate from camp SDK configuration.

## PLA-1327 production verification (2026-10-05)

Verified protected-resource discovery and authorization-server metadata at the hosted endpoint. Reconnected the existing Claude PlayaOS connector through Google sign-in and PlayaOS OAuth consent; Claude successfully loaded the authenticated tool list from `https://api.playaos.app/mcp`. The test preserved per-tool approval controls. A requested packing-list read was blocked by the Claude account's usage limit before execution, so tool-call execution is not claimed as verified.

The current Claude UI uses Customize → Connectors; the older Settings entry redirects there. ChatGPT and VS Code steps follow their linked official guides; those clients were not independently exercised.
