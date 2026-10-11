# ADR-105: Replace member attendance history without deleting annual records

Date: 2026-10-09
Status: Accepted

## Context

Mobile members edit their past attendance alongside profile and travel details. An annual member row also holds travel and ticket records; deleting a deselected history year would destroy unrelated data. Historical attendance does not require an organization planning calendar for every past year.

## Decision

Add optional `yearsAttended` to the existing authenticated self-profile PATCH contract. Validate unique integer calendar years from 1900 through the current UTC calendar year, with at most 150 entries. An empty array clears the selected history; omission leaves it unchanged.

Within the existing profile transaction, lock the acting member's organization-scoped profile before replacing history. Mark omitted past/present rows `not_attending`; upsert selected years with only `attendanceResponse: attending`. Preserve all other annual columns and all future planning rows. Apply explicit camp-year fields afterward, so an explicit annual attendance response takes precedence. The calendar cutoff validates personal history; it does not select the organization's active planning year.

The public profile read reports confirmed attending past/present years, keeping future RSVP planning separate. No schema migration, organization-calendar creation, client-supplied member identity, or cross-camp write is introduced. API deployment must precede clients sending the additive field; the SDK type change alone does not enable it.

## Alternatives

- Delete omitted annual rows: rejected because travel and ticket data would be lost.
- Separate profile/history requests: rejected because one form could save only partly.
- Copy history into another table: unnecessary for the existing annual attendance model.

## Validation

Regression tests cover empty history, duplicate/future years, organization/member query predicates, preservation of unrelated annual columns, untouched future rows, explicit annual precedence, missing locked profiles, and transaction failures. Route tests cover history-only requests and invalid input.

## Related

- [Decision index](../../context/decisions/046-member-attendance-history.md)
- [Membership lifecycle](../../context/intent/feature-membership-lifecycle.md)
- [Public API](../../context/intent/feature-public-api-and-embeds.md)
