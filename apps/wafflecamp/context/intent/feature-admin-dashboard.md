# Feature: Admin dashboard

## What
Camp organizers see a compact summary of campmates, applications, dues, shifts, shelter,
invitations, build and strike participation, and upcoming dates. Each summary links to its
corresponding camp task within the Waffles experience.

## Why
Help organizers identify useful next actions without switching applications immediately after
sign-in. Keep a little camp character while making the numbers easy to understand.

## Acceptance Criteria
- The initial dashboard stays on the Waffles host.
- Metrics reflect the selected active camp year and distinguish people in the system from attendance.
- Failed reads show an unavailable state instead of false zero counts.
- Organizers can open the corresponding task from each summary.
- Unauthorized members cannot read admin dashboard data.

## Related
- [Project Intent](project-intent.md)
- [Decision: Off-season cutover bridge and local dashboard](../decisions/015-off-season-cutover-bridge.md)

## Status
- **Created**: 2026-10-11 (Phase: Build)
- **Status**: Active

## Shared admin presentation boundary (playa-3nz.7)

The live member roster reuses `AdminMemberRoster` with the existing host table,
filters, pagination and row actions. Application queue/actions and activity
presentation are shared; authorization, data loading, cache invalidation and
camp-specific operations remain in the host/API. This bounded extraction does
not replace the admin dashboard or claim full admin parity. BRC adoption and
cross-consumer acceptance remain separate tasks.
See [ADR-122](../../../../docs/decisions/122-shared-camp-portal-components.md).
