# Feature: BM Ticket Tracking

## What
Tracks each member's **Burning Man event ticket** status for the camp year — `have_ticket`, `need_ticket`, `step_enrolled` (STEP), `low_income_approved` — plus confirmation number, notes, and will-call flag.

## Why
The camp must know who still needs a Burning Man ticket to coordinate STEP, low-income, and member-to-member ticket help. This is distinct from camp dues (Givebutter) and has no external API, so it is camp-maintained.

## Acceptance Criteria
- `member_camp_years.ticket_status` is set from applicant self-report at apply and editable by admins at `/admin/tickets`.
- Values are constrained to the BM ticket enum; null/unknown exports as blank.
- Givebutter dues payments do NOT change ticket_status (dues ≠ BM ticket).

## Related
- [Project Intent](project-intent.md)
- [Decision: BM Ticket Tracking](../decisions/005-bm-ticket-tracking.md)

## Status
- **Created**: 2026-06-26 (Phase: Intent)
- **Status**: Draft
