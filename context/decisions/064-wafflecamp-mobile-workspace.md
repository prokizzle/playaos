# Decision: Wafflecamp mobile joins the workspace

Import the independently released native companion with filtered history, preserved Expo/store identity and SDK-compatible dependency resolution. Keep application auth/data migration and release publication separate. See [ADR-127](../../docs/decisions/127-wafflecamp-mobile-workspace.md) for compatibility, exclusions and rollback.

## Related

- [Decision: Public core repo, private camp repos](077-public-core-private-camp-repos.md)
- [Feature: Camp websites and native companion](../intent/feature-camp-websites.md)
- [Pattern: Camp consumer isolation](../knowledge/patterns/camp-consumer-isolation.md)
- [Decision: Camp consumer registry and reference templates](075-camp-consumer-registry.md)
- [Mobile intent](../../apps/wafflecamp-mobile/context/intent/project-intent.md)

- [Anti-pattern: Stale source checkout imports](../knowledge/anti-patterns/stale-source-checkout-import.md)

## Status

- **Created**: 2026-10-27
- **Status**: Accepted

## Security review correction

Round2 removes private reviewer metadata and secret copies from the filtered import ancestry/tag while retaining the protected PlayaOS base. The same credential in an existing legacy web seeder is replaced with private environment input and no password logging. Exposed legacy reviewer access is revoked independently; production write freeze and backend activation remain separate controls. Native logout and static document-preview regressions are documented in the app's client-security decision.
