# Decision: Applications & Vetting Technical Approach

## Context
Implementing the application wizard and admin vetting flow.

## Decision
Public multi-step wizard writes a draft `applications` row (resumable), then a submitted row; rows are year-scoped with `UNIQUE(user_id, year)`. The admin review UI (`/admin/applications`) transitions status (pending → interview → accepted/rejected). On approval, `src/app/(portal)/admin/applications/actions.ts` upserts the member's `member_camp_years` row (mapping self-reported ticket intent) and sets role. The apply funnel uses Supabase magic-link auth.

## Rationale
Draft+submit lets applicants resume long forms; year-scoping isolates cycles; approval is the single transition point from applicant to member.

## Alternatives Considered
- **External form (Typeform/Google Forms)** — no integration with member records/RLS.
- **Single-step form** — poor UX for a long application; no resume.

## Outcomes
- 2026-10-08: Fixed Sentry WAFFLES-ADMIN-9Z. Mobile submission keeps form writes under member RLS and uses a server service client only for the validated, authenticated user’s fixed `pending` status transition. Transition validation runs before application writes. The status write compares the validated prior status and returns `409` if that status changed concurrently. Retrying a saved pending application with a registered profile finishes only the profile write.

## Related
- [Project Intent](../intent/project-intent.md)
- [Feature: Applications & Vetting](../intent/feature-applications-vetting.md)
- [Decision: Tech Stack](001-tech-stack.md)

## Status
- **Created**: 2026-06-26 (Phase: Intent)
- **Status**: Accepted
