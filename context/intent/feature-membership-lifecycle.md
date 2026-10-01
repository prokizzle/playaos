# Feature: Membership Lifecycle

## What

The path a person takes from interested outsider to prepared camp member: applying, being
reviewed, being accepted, and completing onboarding for the year.

Camps define their own application questions and onboarding questionnaires, including questions
that only appear based on earlier answers. Applicants can be accepted, rejected, or waitlisted,
and existing members can refer newcomers.

Membership is per year — returning members re-confirm attendance and refresh their details each
season.

## Why

Choosing who joins is one of the highest-stakes decisions a camp makes, and it is usually done by
a small group under time pressure with incomplete information.

Camps also need current information about who is actually coming: an out-of-date roster produces
wrong food orders, wrong shelter counts, and wrong budgets. Making members maintain their own
details is the only approach that scales.

## Acceptance Criteria

- [ ] Prospective members can apply through the camp's public site
- [ ] Camps can define their own application and onboarding questions
- [ ] Administrators can accept, reject, or waitlist applicants
- [ ] Accepted members are guided through onboarding before being considered ready
- [x] Accepted members receive payment guidance only when the configured payment path can identify them reliably
- [ ] Members confirm attendance and refresh their details each camp year
- [ ] Existing members can refer newcomers
- [x] Anonymous apply cannot mutate established camp profiles (member/admin/super_admin or non-submittable status) via email alone (PLA-1075)
- [x] Admins see free-text applicant socials as clickable platform buttons when URLs or handles are recognized (PLA-1087)
- [x] Profile status changes do not depend on a silent-skip pg_net GUC webhook; side effects stay on the portal approval path (PLA-1220)
- [ ] Members can verify a phone number by SMS OTP — domain + provider landed (PLA-1272); `/api/v1` endpoints + member UI still to come

## Related

- [Project Intent](project-intent.md)
- [Decision: Configurable Questionnaires](../decisions/005-configurable-questionnaires.md)
- [Crowded integration developer guide](../../docs/guides/crowded-integration.md)
- [Feature: Member Groups](feature-member-groups.md)
- [Feature: Public API and Embeds](feature-public-api-and-embeds.md)
- [Pattern: Camp Year Derivation](../knowledge/patterns/camp-year-derivation.md)
- [Anti-Pattern: Server Clock As Camp Year](../knowledge/anti-patterns/server-clock-as-camp-year.md)
- [Decision: Scheduled Jobs That Need Node Run on services/api](../decisions/031-node-scheduled-jobs-via-api.md) — PLA-328 db webhook retired (PLA-1220)
- [Decision: Admin member-photo exports run as a pgmq job into a private bucket](../decisions/040-member-photo-export-jobs.md) — PLA-1217
- [Anti-Pattern: RLS keyed on a claim browser sessions don't carry](../knowledge/anti-patterns/rls-keyed-on-missing-claim.md) — why phone_verifications ended up server-only (no session policy) rather than on an OAuth-only claim (PLA-1272)

## Status
- **Created**: 2026-07-29 (Phase: Intent)
- **Updated**: 2026-09-16 (PLA-1087 applicant socials as clickable buttons)
- **Updated**: 2026-09-17 (PLA-1220 retire silent-skip member-status pg_net webhook)
- **Updated**: 2026-09-30 (PLA-1217 admin member-photo export: private bucket + pgmq job)
- **Updated**: 2026-09-30 (PLA-1272 phone verification: Twilio OTP + server-only RLS)
- **Status**: Active (already implemented)
