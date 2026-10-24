# Anti-pattern: Switching self-signup into administrative assignment

## Problem
A similarly named SDK helper can select a different route when its client is
bound to a member token. In particular, an administrator's bound shift signup
can enter the administrative assignment route rather than the existing embed
self-service workflow. Mobile member actions also reject full shifts instead
of providing the embed workflow's waitlist.

## Use instead
Choose the supported protocol in the authenticated host adapter. Keep BRC's
embed self-service callback supplied with its verified current member token;
use the bound client for member-scoped reads. Never pass forced-assignment
options through shared member UI. Capability flags describe that selected
protocol; mutation authorization and eligibility remain at the API boundary.

## Related
- [Shifts and labor](../../intent/feature-shifts-and-labor.md)
- [Shared portal decision](../../decisions/058-shared-camp-portal-components.md)
- [Consumer isolation](../patterns/camp-consumer-isolation.md)
- [UI-kit pattern](../patterns/ui-kit-three-tier.md)

## Status
- **Created**: 2026-10-24 (Phase: Learn)
- **Status**: Active
