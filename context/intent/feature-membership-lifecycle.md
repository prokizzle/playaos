# Feature: Membership Lifecycle

## What

The path a person takes from interested outsider to prepared organization member: applying,
being reviewed and accepted, then completing onboarding for each event they attend. Organization
membership is shared across events; attendance, readiness, and event logistics are event-specific.

Camps define their own application questions and onboarding questionnaires, including questions
that only appear based on earlier answers. Applicants can be accepted, rejected, or waitlisted,
and existing members can refer newcomers.

Returning members confirm attendance and refresh event-specific details independently for each
event.

Camp organizers can draft and customize agreements before publishing them for members to read and sign.

## Why

Choosing who joins is one of the highest-stakes decisions a camp makes, and it is usually done by
a small group under time pressure with incomplete information.

Camps also need current information about who is actually coming: an out-of-date roster produces
wrong food orders, wrong shelter counts, and wrong budgets. Making members maintain their own
details is the only approach that scales.

## Acceptance Criteria

- Administrators find members, applicants and contacts with consistent name matching despite missing accents or small spelling mistakes; lists and totals agree within the current camp.

- The member directory follows the event the member is viewing (ADR-132). The event decides who has paid dues, who is attending, arrival and departure dates, and leadership titles. On a camp year with no event, the camp year decides them. History badges stay per year (playa-0i3qp.11.2.21).

- The member checklist, important dates and referrals pages follow the event the member is viewing (ADR-132), or the camp year when it has no event; never the server clock. Checklist writes re-authorize the event the page was rendered for, so a stale page cannot write into another event (playa-0i3qp.11.2.21).

- Full camp administrators can replace a member’s directory photo from that member’s detail page. The target stays within their camp, failed saves remain retryable, and the retained original photograph is preserved.

- Members can retrieve their own original photo for recropping without administrator access. Missing originals remain visible failures, and recropping the avatar preserves the original photograph.

- Manual interviews use the selected timezone even when an organizer's device
  uses another zone. Clock-change times that do not exist or occur twice require
  correction. Failed scheduling keeps the draft and supports retry without
  overlapping submissions.

- Uncollected application consent and personal details remain unknown; matching submission retries recover the original accepted result without overwriting answers or notifying twice.

- [x] Applicants can reply to manual interview invitations and organizers can read those replies in the application conversation.


- [x] Imported member photos remain visible in the directory and profile after storage migration.

- [x] Invalid application transitions are rejected before saving; submissions cannot select another member or camp, change privileges, or leave application and membership statuses inconsistent (PLA-1398).

- [x] Members can upload or replace their original camp photo separately from their directory avatar, and see when the original has been saved (PLA-1377).

- [ ] Prospective members can apply through the camp's public site
- [ ] Camps can define their own application and onboarding questions
- [ ] Administrators can accept, reject, or waitlist applicants
- [ ] Accepted members are guided through onboarding before being considered ready
- [x] Accepted members receive payment guidance only when the configured payment path can identify them reliably
- [ ] Members confirm attendance and refresh their details for each event they attend
- [ ] A member can update attendance and logistics for one event without changing another event, including when multiple events occur in the same calendar year
- [ ] Existing members can refer newcomers
- [x] Anonymous apply cannot mutate established camp profiles (member/admin/super_admin or non-submittable status) via email alone (PLA-1075)
- [x] Admins see free-text applicant socials as clickable platform buttons when URLs or handles are recognized (PLA-1087)
- [x] Profile status changes do not depend on a silent-skip pg_net GUC webhook; side effects stay on the portal approval path (PLA-1220)
- [x] An application invitation cannot be stuck forever. A definite send failure releases the delivery claim so the next attempt can send. An admin can release uncertain claims, and pending claims older than 10 minutes, for one application. Accepted sends are never released. Before releasing an `uncertain` claim, the admin checks the provider (Resend) for the message: if it was sent, releasing lets the next attempt send a duplicate.
- [x] Admin member operations that take a year (attendance, bike interest) default to the active camp year. An explicit year must already exist.
- [x] Application lists and capacity can be read for one event; two events in the same year never mix applications or share an approval cap (ADR-132, playa-0i3qp.11.3.7)
- [x] New applications (embed, portal, promote) record their event, so event-scoped lists and capacity include them; the year is the active camp year, never the clock (ADR-132, playa-0i3qp.11.3.7)
- [x] Admins edit, read and export a member's participation for one event; an edit never creates a participation, and two events in the same year never mix (ADR-132, playa-0i3qp.11.3.7)
- [x] An archived event's applications are read-only for admins too: transitions, interviewer assignment, invites, red flags, interview notes, referrer edits, messages and the legacy admin application route refuse with `EVENT_READ_ONLY` before they write or send. Recording an invitation or a message that was already delivered still succeeds (ADR-132, playa-0i3qp.11.2.33)
- [x] Interview booking on an archived event is refused with `EVENT_READ_ONLY`: admin manual scheduling, the public schedule page and API, the embed book and reschedule, and booking-token creation. A refused reschedule keeps the old booking. Cancelling an interview stays allowed, because interviewer time is shared across events (ADR-132, playa-0i3qp.11.2.39)
- [x] `/admin/applications/[id]` shows an application of an archived event read-only: an "Archived · read-only" badge, no transition, invite, assignment, scheduling, red flag, note or message controls. Elsewhere a refused note, rejection or red flag keeps its typed text and shows the error (ADR-132, playa-0i3qp.11.2.63)
- [x] An approval into a full event is refused with `EVENT_FULL` (409, details `{ eventId, confirmed, capacity }`) on every path: portal actions, the legacy admin application route (now the shared transition), `/api/v1`, embed (`event_full`) and MCP. The organizer can add the applicant to the event waitlist instead; approving a waitlisted applicant later confirms them when a seat is free (playa-0i3qp.11.59)
- [x] An invite with no interviewer assigns the camp's admin with the fewest pending invites in the application's own event (or year), then the one assigned least recently. It works on every server path; before, it found no one (playa-0i3qp.11.2.41)
- [x] Deleting a camp profile cannot break at runtime because a new profile FK was added. A schema-driven test fails when a restricting FK to `profiles` is not handled by `deleteCampProfile`.
- [ ] Members can verify a phone number by SMS OTP — domain + provider landed (PLA-1272); `/api/v1` endpoints + member UI still to come
- [x] A member's arrival, departure and attendance answer on their profile belong to the selected event. Attendance shows and saves only when an event is selected; a "not attending" answer releases future shifts in the same save as the profile update, so both happen or neither does. Arrival after departure is refused on every path (ADR-132, playa-0i3qp.11.2.23). Every participation date must be a real `YYYY-MM-DD` day; anything else is refused before a write, and a legacy-year edit that would leave the annual record's dates inverted is refused too (playa-0i3qp.11.2.36)
- [x] The admin Accounts Duplicates tab also finds profiles in one camp that share an email (any case, surrounding spaces ignored) under different names, labeled Same email. An anonymous application submit always creates its own profile, so a second submit under another name surfaces here for merging. Pairs already matched by name are not repeated, dismissed pairs stay out (a camp email shared by three or more profiles shows only its remaining pairs), and profiles in different camps are never grouped. The tab badge counts every group the tab shows (playa-0i3qp.11.77)

## Cutover acceptance

- Existing camp workflows retain their authorization, annual state, notifications, editable contracts, and signed records when their backend changes.
- A failed request cannot silently write to a different backend.
- Production migration requires source-data reconciliation and operational acceptance; code readiness alone is insufficient.

## Member attendance history

- Members can save profile details and personal attendance history together.
- Deselecting a past year preserves its travel and ticket records; future attendance planning remains intact.
- History cannot claim future years, and one camp's history update cannot affect another camp.
- An explicit annual attendance choice takes precedence when supplied with a history update.
- Attendance history is annual-only (ADR-132): ticking or un-ticking a year writes only that year's annual record. It never creates, changes or releases seats on that year's main event participation (playa-0i3qp.11.5.4).

- [x] Organizers can request changes to agreement text and see the applied changes before publishing
- [x] The assistant receives the current agreement text and reports failed edits, including requests rejected before an edit can be applied
- [x] An empty draft cannot be published, and publishing is unavailable while changes are being generated
- [ ] Agreement purposes are independent: publishing a community agreement must not replace a liability waiver
- [ ] Organizers can save unfinished drafts and reopen published content for revision

## Related

- [Decision: Consistent member-name search](../decisions/063-consistent-member-name-search.md)
- [Pattern: Member-name search](../knowledge/patterns/member-name-search.md)
- [Planned event operations](feature-event-operations.md) — approved target; existing annual behavior remains until migration and cutover

- [Pattern: Server Action authorization](../knowledge/patterns/server-action-authorization.md)
- [Decision: Administrator member photos](../decisions/062-portal-admin-member-photo-uploads.md)
- [Pattern: Three-tier UI](../knowledge/patterns/ui-kit-three-tier.md)
- [Decision: Member-self original photo recropping](../decisions/061-member-self-original-photo-recropping.md)
- [Decision: Manual interview times](../decisions/060-manual-interview-time-resolution.md)
- [Anti-pattern: Browser-zone parsing](../knowledge/anti-patterns/browser-zone-as-configured-zone.md)
- [Decision: Public application receipts](../decisions/059-public-application-receipts.md)
- [BRC public applications](../../apps/brc-pickleball-club/context/intent/feature-public-applications.md)
- [BRC application review](../../apps/brc-pickleball-club/context/intent/feature-admin-applications.md)
- [BRC administration](../../apps/brc-pickleball-club/context/intent/feature-admin-portal.md)

- [Decision: Inbound application replies](../decisions/053-inbound-application-replies.md)


- [Anti-pattern: Global client inside a transaction](../knowledge/anti-patterns/global-client-inside-transaction.md)

- [Pattern: Domain logic in portal-data](../knowledge/patterns/domain-logic-in-portal-data.md)

- [Decision: Waffles cutover compatibility](../decisions/042-waffles-cutover-compatibility.md)

- [Project Intent](project-intent.md)
- [Decision: Configurable Questionnaires](../decisions/005-configurable-questionnaires.md)
- [Crowded integration developer guide](../../docs/guides/crowded-integration.md)
- [Feature: Member Groups](feature-member-groups.md)
- [Feature: Dues and Payments](feature-dues-and-payments.md) — event dues selection is a separate event-scoped contract
- [Feature: Public API and Embeds](feature-public-api-and-embeds.md)
- [Pattern: Camp Year Derivation](../knowledge/patterns/camp-year-derivation.md)
- [Anti-Pattern: Server Clock As Camp Year](../knowledge/anti-patterns/server-clock-as-camp-year.md)
- [Decision: Scheduled Jobs That Need Node Run on services/api](../decisions/031-node-scheduled-jobs-via-api.md) — PLA-328 db webhook retired (PLA-1220)
- [Decision: Admin member-photo exports run as a pgmq job into a private bucket](../decisions/040-member-photo-export-jobs.md) — PLA-1217
- [Anti-Pattern: RLS keyed on a claim browser sessions don't carry](../knowledge/anti-patterns/rls-keyed-on-missing-claim.md) — why phone_verifications ended up server-only (no session policy) rather than on an OAuth-only claim (PLA-1272)

- [Decision: Member attendance history](../decisions/046-member-attendance-history.md)

## Shared admin presentation (playa-3nz.7)

Member rosters and application queues reuse public shared presentation with
host-owned queries, columns, filters and injected actions. API-projected
workflow capabilities govern visible/enabled operations; missing capabilities
do not grant permission. They are advisory snapshots, with canonical mutations
retaining all authorization and business checks. Acknowledged writes await
canonical reconciliation; retrying a failed read does not repeat the write.
See [the shared portal decision](../decisions/058-shared-camp-portal-components.md)
and [source inventory](../../docs/plans/shared-camp-portal-parity.md).

Member detail uses the configured active camp year; only a real API 404 becomes
not-found. Other read failures remain unavailable, including edit history. Live
W edit history consumes the shared activity feed. The
[reconciliation pattern](../knowledge/patterns/camp-consumer-isolation.md#canonical-reconciliation-after-admin-writes)
defines lock lifetime and accepted canonical-read requirements. Independent
scheduler defect `playa-chhay` remains separately tracked.

## BRC member preparation

Club profile edits, photos and communication choices preserve explicit clearing
and saved-state confirmation. Published agreements and receipts retain identity
and signing completion is recognized by refreshed preparation status, rather
than by an inferred application record. Other members' private details remain
inaccessible. See [BRC member intent](../../apps/brc-pickleball-club/context/intent/feature-member-portal.md)
and [BRC identity decision](../decisions/047-brc-api-identity.md).

## Status
- **Updated**: 2026-10-16 (AI waiver editing repaired; document lifecycle gaps explicitly outstanding)
- **Updated**: 2026-10-13 (original photo uploads and application transition validation)
- **Created**: 2026-07-29 (Phase: Intent)
- **Updated**: 2026-09-16 (PLA-1087 applicant socials as clickable buttons)
- **Updated**: 2026-09-17 (PLA-1220 retire silent-skip member-status pg_net webhook)
- **Updated**: 2026-09-30 (PLA-1217 admin member-photo export: private bucket + pgmq job)
- **Updated**: 2026-09-30 (PLA-1272 phone verification: Twilio OTP + server-only RLS)
- **Updated**: 2026-11-02 (event attendance and readiness are independent per event; profile saves bind to the rendered event)
- **Updated**: 2026-10-07 (Waffles cutover: invitation delivery-claim release, active-year default for member operations, profile-delete FK guard)
- **Updated**: 2026-10-09 (WAF-380 nondestructive attendance history)
- **Updated**: 2026-11-10 (attendance history no longer mirrors onto the year's main event; member profile and onboarding saves go through the shared participation writer)
- **Updated**: 2026-11-07 (member profile saves attendance and travel to the selected event)
- **Updated**: 2026-11-08 (participation dates must be canonical ISO days; legacy-year inverted pairs are refused); 2026-11-05 (application lists and capacity are event-scoped; the approval cap counts per event; admin member edits, detail and export are event-scoped through the shared participation writer)
- **Updated**: 2026-11-08 (admin application writers refuse an archived event and lock profiles before the application; interviewer auto-assignment works on server paths)
- **Updated**: 2026-11-09 (interview booking refuses an archived event; cancels stay allowed)
- **Updated**: 2026-11-11 (the admin application detail page is read-only for an archived event)
- **Updated**: 2026-11-10 (Accounts Duplicates tab groups same-org profiles by case-insensitive email — playa-0i3qp.11.77)
- **Status**: Active (already implemented)
