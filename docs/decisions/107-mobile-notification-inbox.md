# ADR 107: Member notification inbox and individual read receipts

## Status
Accepted — 2026-10-10. Receipt migration applied to production on 2026-10-11; API deployment and companion/native adoption pending.

## Context
The mobile inbox currently reads sent messages and stores individual read receipts. The existing
canonical `/notifications` endpoint is an operational log and `/notifications/seen` advances a
whole-inbox high-water mark. Neither preserves selective mobile read behavior. The original
PLA-984 migration explicitly allows adding receipts alongside the high-water mark later.

## Decision
Add member-token-only `GET /notifications/inbox` with paginated messages, total and whole-inbox
unread count, plus `PUT /notifications/inbox/read` accepting up to 100 explicit notification IDs.
Both bind the recipient to the verified profile even for administrators. Only sent messages
addressed to that profile in the authenticated organization, or empty-recipient broadcasts explicitly
addressed to all or the current profile role, are eligible. Canonical broadcasts use `data.role`;
legacy-compatible audience metadata uses `data.audience` (which takes precedence). Super admins
match the admin audience. Empty-recipient logs without a matching audience stay excluded.

Store receipts in `notification_reads`, scoped by organization, profile and notification. Reads
consider both an explicit receipt and the existing profile high-water mark. Selective writes do
not advance that mark; the portal's existing whole-inbox behavior remains valid. Bulk mobile
writes acknowledge only supplied IDs, never messages arriving after the displayed list.

The receipt table has RLS enabled with no browser policies and revoked anon/authenticated/rls_client
privileges. Server API queries use dbAdmin after identity verification. Foreign keys cascade on
profile, notification or organization deletion. All read and write joins include organization scope.
The API returns message text, timestamps and an optional sender-provided link, excluding recipient
lists, delivery errors and other arbitrary administrative metadata.

## Rationale
An additive contract avoids changing portal/log consumers and preserves the mobile read model.
Explicit-ID bulk acknowledgement prevents arrival races. Denying direct client access keeps the
only write path behind verified identity and recipient validation; there is no browser receipt use.

## Alternatives
Using `/notifications/seen` for an individual tap would incorrectly acknowledge other messages.
Client-local receipts would diverge across devices. Changing the operational log contract would
break existing admin consumers. A browser receipt policy is unnecessary for this API-only path.

## Outcomes
Verified locally: 2,287 affected unit tests and 237 runtime database/RLS tests passed, including
16 actual inbox SQL/isolation cases. Type checks, lint, package/API builds and generated contract
checks passed. Companion/mobile adoption and native OAuth activation remain separate migration
steps.

On 2026-10-11, Supabase CLI dry-run confirmed `20261011023935_mobile_notification_reads.sql`
was the sole pending migration on production API project `exampleprojectrefaaa`; it was then
applied. Verified its migration ledger entry, RLS enabled, browser-role SELECT denial and both
receipt cascade indexes. The canonical API deployment follows this schema prerequisite;
companion/native adoption and native auth/backend activation remain separate steps.

## Related
- [Communications](../../context/intent/feature-communications.md)
- [Public API](../../context/intent/feature-public-api-and-embeds.md)
- [Context index](../../context/decisions/048-mobile-notification-inbox.md)
