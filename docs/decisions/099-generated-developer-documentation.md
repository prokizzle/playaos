# ADR-099: Generate developer reference and share setup instructions

- Status: Accepted (generation of Mintlify navigation superseded by ADR-135)
- Date: 2026-10-05
- Issue: PLA-1323

## Context

The committed OpenAPI document contains the API operations, while handwritten Mintlify navigation exposes only a small subset. The scope table also diverged from the platform's canonical scope list. Marketing prompts, the developer console, and the agent-readable SDK guide disagree about credentials and hosts. Newly provisioned OAuth credentials were shown separately but omitted from the copied setup prompt.

## Decision

Generate API MDX pages, resource navigation, the introduction resource table, and the scope table with `pnpm generate:docs`. Read operations from the exported OpenAPI document and scopes from `API_KEY_SCOPES`. Preserve the established six page URLs. Normalize resource tag casing; reject missing tags, page collisions, and undocumented scope descriptions. `--check` fails on missing, changed, or stale generated content. CI runs it after the existing OpenAPI export check and validates the Mintlify build.

Keep authored prose outside generated sections. The public setup guide and developer quickstart embed the same instructions used by the marketing and platform prompt builders, in a client-safe shared package subpath. Personal MCP setup has a separate prompt because its OAuth/personal-key identity differs from the org integration.

Pass a newly generated org key directly to setup on the same page. Return the confidential client ID with the one-time secret and interpolate both into the current prompt. Keep raw credentials in component memory; do not persist them, include them in URLs, or retrieve previously generated secrets.

## Alternatives and consequences

Manual page/scope maintenance repeats the drift; native OpenAPI navigation alone does not check our resource overview, scope table, or coding prompts. Generation adds a required step when API contracts change, with a CI check and regeneration command to make omissions visible.

The existing Mintlify config is excluded from schema scanning because its top-level `openapi` setting is not an OpenAPI version. The front-matter dependency is patched to use js-yaml 4's safe `load` API while retaining the repository's security override.

## Related

- [Public API and Embeds](../../context/intent/feature-public-api-and-embeds.md)
- [AI Agent Access](../../context/intent/feature-ai-agent-access.md)
- [Decision index](../../context/decisions/039-generated-developer-documentation.md)
