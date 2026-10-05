# ADR-100: Publish developer documentation in the PlayaOS app

- Status: Accepted
- Date: 2026-10-05
- Issue: PLA-1323 follow-up

## Context

The OpenAPI contract and corrected SDK/MCP guides were committed in the Mintlify docs app, but `docs.playaos.app` was published separately from the root PlayaOS app. Documentation content and product links could therefore drift, and the production site did not automatically receive a docs publication when application code was deployed.

## Decision

Publish the focused developer documentation at `/docs` in the root Next.js app using Fumadocs. Generate interactive API operation pages from `apps/docs/openapi.json` with Fumadocs OpenAPI as part of both development startup and production builds. Keep hand-authored SDK setup, API-client, React/application form, authentication, scopes, MCP, and changelog pages in the Fumadocs MDX source. Do not add general camp portal help to this developer section.

Point marketing navigation and coding-agent setup links at `https://playaos.app/docs`. The application deployment now publishes the docs with the product. The existing OpenAPI export and drift check remain the API contract source; generated Fumadocs endpoint pages are build artifacts and are not committed.

## Alternatives

- Continue publishing Mintlify separately: leaves docs deployment independent of the app and preserves the current visibility gap.
- Render only Scalar: smaller setup, but it does not provide the SDK guide, onboarding, changelog, or docs navigation.

## Consequences

- Developers get a searchable first-party docs section, an interactive endpoint reference, SDK setup material, and a dated changelog.
- Root app builds generate endpoint pages from the committed OpenAPI file. API contract changes remain covered by the existing OpenAPI export and docs drift checks.
- The `docs.playaos.app` custom-domain assignment must be pointed at the new deployment separately if we want that hostname to serve this route; `/docs` is available on the app's existing domain.

## Related

- [ADR-099: Generated developer documentation](099-generated-developer-documentation.md)
- [Public API and embeds](../../context/intent/feature-public-api-and-embeds.md)
- [AI agent access](../../context/intent/feature-ai-agent-access.md)
