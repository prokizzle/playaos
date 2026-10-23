# Decision: BM Ticket Tracking Technical Approach

## Context
Tracking each member's Burning Man event ticket status (distinct from camp dues).

## Decision
Store status on `member_camp_years.ticket_status` (Postgres enum: `have_ticket`, `need_ticket`, `step_enrolled`, `low_income_approved`; migration `00041_add_ticket_sap_tracking.sql`), plus confirmation number, notes, and will-call flag. Populate from applicant self-report at apply (`looking → need_ticket`, `have_ticket → have_ticket`, `unsure → null`) and manual admin edits at `/admin/tickets`. Do NOT derive from Givebutter (a Givebutter "ticket" is camp dues, not a BM ticket).

## Rationale
Burning Man tickets are external (lottery/STEP/low-income) with no API, so self-report + manual admin is the only viable source. The enum captures BM-specific programs (STEP, low-income).

## Alternatives Considered
- **Derive from Givebutter ticket purchases** — wrong: that is dues; would falsely mark dues-payers as having a BM ticket.
- **Free-text field** — loses queryability and segment/export consistency.

## Outcomes
- **2026-10-06:** The `/admin/tickets` page read now goes through the PlayaOS facade, preserving
  the ticket and vehicle-pass fields, page filtering, and unfiltered stats. Writes remain in the
  Supabase-backed server actions until their authenticated API mutations are adopted in a later
  cutover wave.

## Related
- [Project Intent](../intent/project-intent.md)
- [Feature: BM Ticket Tracking](../intent/feature-bm-ticket-tracking.md)
- [Decision: Tech Stack](001-tech-stack.md)

## Status
- **Created**: 2026-06-26 (Phase: Intent)
- **Status**: Accepted
