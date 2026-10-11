# ADR-108: Self-only mobile member dashboard

## Status
Accepted — 2026-10-11. Authorized continuation of the Waffles/native cutover.

## Context
The portal dashboard's checklist differs from the native briefing and lacks its balance and shift rows.
The corrected companion legacy contract must have a canonical equivalent before native adoption.

## Decision
Add GET `/members/me/mobile-dashboard?dateFrom=YYYY-MM-DD`, requiring members:read and a verified
member token. Pin org/profile even for admins. Require a configured active camp year; do not infer one.
Use explicit profile projection, annual attendance, member-scoped dues balance/base-paid views, annual
shelter assignments, active assigned mobile shifts pinned to the resolved year, visible annual dates, and active annual signable
documents minus completed signatures. Scope every tenant query and join to org and member as applicable.
Profile/configuration failure fails the request; independent section failures return JSON failedSections.
Do not infer zero balances from absent amounts. No database migration, privilege expansion, or auth activation.
The companion uses a validated temporary REST bridge; no SDK publication is required. Native adoption uses
new account/host/day cache keys and restores Set failure metadata explicitly, retaining existing invalidation.

## Rationale
One small self contract preserves existing native requirements and unknown states without exposing admin finance.

## Alternatives
Portal checklist reuse changes native requirements. Privileged finance listing and legacy fallback are rejected.

## Outcomes
Referral links are built from the verified organization slug with the shared public-origin helper, preserving camp routing and encoding the member code.

Local verification is recorded in the Context Mesh changelog; deployments and device acceptance are separate.

## Related
- [Decision: Self-only mobile member dashboard](../../context/decisions/049-mobile-member-dashboard.md)
- [Feature: Dues and payments](../../context/intent/feature-dues-and-payments.md)
- [Feature: Public API and embeds](../../context/intent/feature-public-api-and-embeds.md)
