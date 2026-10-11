# Decision: Self-only mobile member dashboard

## Context
Native preparation needs balance, assignment, signature and attendance information without changing portal readiness policy.

## Decision
[ADR 108](../../docs/decisions/108-mobile-member-dashboard.md) defines a member-token-bound aggregate,
configured active year, explicit tenant/member query scopes and independent section availability.
Absent amounts remain unknown. A temporary validated companion REST bridge precedes native adoption.

## Rationale
One self-only contract preserves native behavior without granting administrative financial access.

## Alternatives Considered
Portal checklist reuse changes requirements; privileged financial listing and database fallback defeat the boundary.

## Outcomes
Shelter summaries require confirmed assignments because the dashboard does not expose invitation/request status.

Review corrections pin shift reads to the already resolved year and exclude canceled/waitlisted assignments. Referral URLs use the verified organization slug and encoded member code through the shared public-origin helper.

Local checks are recorded in the changelog. Deployment and installed-device acceptance remain outstanding.

## Related
- [Project Intent](../intent/project-intent.md)
- [Feature: Public API and embeds](../intent/feature-public-api-and-embeds.md)
- [Feature: Dues and payments](../intent/feature-dues-and-payments.md)

## Status
- **Created:** 2026-10-11 (Phase: Build)
- **Status:** Accepted
