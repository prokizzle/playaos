# Decision: Camp consumer registry and reference camp templates

## Context

The open-source repository is produced from this one by a filter that removes the real camp apps and their mobile release workflows. CI, local verify and root tests named those apps directly, so a checkout without them failed, and the public repository would have had no example camp app.

## Decision

- Each camp consumer app marks itself in its `package.json` (`"playaos": {"campConsumer": {"scope", "kind"}}`). CI and local verify discover the marked apps on disk and run one shared runner per phase. An absent app selects nothing; adding one needs no CI change.
- Two generic, rebrandable reference apps replace the camp apps publicly: a Next.js camp site template and an Expo camp mobile template. Both use only published `@playaos/*` contracts and ship as a fictional "Example Camp" configured by environment.
- The mobile template reads camp data through a deployed site template with the member's own token; it never holds an org API key.
- The templates are checked in CI like any camp app but have no deployment or release project.
- The real camp apps stay in this private repository, unchanged.

See [ADR-139](../../docs/decisions/139-camp-consumer-registry-and-reference-templates.md).

## Related

- [Decision: Public core repo, private camp repos](077-public-core-private-camp-repos.md)
- [ADR-139](../../docs/decisions/139-camp-consumer-registry-and-reference-templates.md)
- [Decision: Camp sites share the workspace](046-camp-sites-workspace.md)
- [Decision: Wafflecamp mobile workspace](064-wafflecamp-mobile-workspace.md)
- [Feature: Camp websites](../intent/feature-camp-websites.md)
- [Pattern: Camp consumer isolation](../knowledge/patterns/camp-consumer-isolation.md)

## Status
- **Created**: 2026-12-26 (Phase: Build)
- **Status**: Accepted
