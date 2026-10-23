# Feature: Applications & Vetting

## What
Public multi-step application wizard (with resumable drafts) and the admin review flow that vets applicants and promotes them to members for a given camp year.

## Why
Camp membership is curated. A structured, resumable application plus an admin review queue makes vetting consistent and auditable, and cleanly transitions an applicant into a member record for the year.

## Acceptance Criteria
- Applicants can save a draft and submit one application per camp year (UNIQUE(user_id, year)).
- Admins can review, accept, reject, and track interview/status states.
- Approval creates/updates the member's `member_camp_years` row and role.

## Related
- [Project Intent](project-intent.md)
- [Decision: Applications & Vetting](../decisions/003-applications-vetting.md)

## Status
- **2026-10-08 maintenance**: Implemented the WAFFLES-ADMIN-9Z protected-status write fix; deployment pending.
- **Created**: 2026-06-26 (Phase: Intent)
- **Status**: Draft
