# Feature: Communications

## What

How a camp reaches its members: transactional email tied to events like approval or payment,
bulk announcements, in-app notifications, and important dates.

Administrators can manage templates, see what was delivered, and retry failures. Camps maintain
contact records and can synchronise them with outside address books.

## Why

Camp organisers spend an enormous amount of time repeating themselves — the same deadline
reminder, the same payment nudge, to a slightly different subset of people each time.

Delivery failures matter more than usual here. A member who never received the packing deadline
finds out in the desert, so knowing what actually arrived is as important as sending it.

## Acceptance Criteria

- Application mail and spreadsheet delivery follow saved acceptance. Unknown delivery is reported without claiming a send or replaying all recipients on submission retry.

- Members can change optional community communication preferences and see saved
  values confirmed. Failed status reloads do not repeat consent writes.
- Administrative notification controls reflect the member’s current permission;
  hiding them never replaces authorization of the saved change.

- [x] Camps can choose their receiving and sending services independently without changing applicant conversations.
- [x] Failed or uncertain forwarding remains visible for repair without silently switching the service or account.

- [x] Enabling applicant reply forwarding does not change the service used for ordinary camp mail.

- [x] Camps can select delivery tracking for their own messages without rerouting messages sent by legacy systems.

- [x] Applicant reply processing remains disabled until the delivery system and ownership are accepted for rollout.

- [x] Interviewers can reply directly to applicants from forwarded emails. Those direct replies are not automatically added to the portal conversation.

- [x] Applicant email replies appear in the correct camp conversation and are forwarded to the assigned interviewer. Repeated deliveries do not create duplicate conversations or forwarding jobs; exhausted or uncertain forwarding stays available for reconciliation.


- [x] When enabled, active attending members with a directory photo but no original receive at most one original-photo reminder each week; saving the original clears eligibility (PLA-1377).
- [x] Organizers receive queued feedback while a custom audience is prepared in the background.
- [x] Interrupted preparation can resume without asking organizers to resubmit.
- [x] An uncertain send is held for reconciliation rather than sending a duplicate announcement.

- [x] Notification links stay within the camp site.


- [x] Members can read their own sent messages and acknowledge individual messages without marking other messages read.

- [ ] Members are notified automatically at key lifecycle moments
- [x] In-app notifications update live for an active portal session without blocking navigation
- [ ] Administrators can send announcements to the camp or a subset
- [ ] Administrators can see delivery outcomes and retry failures
- [ ] Camps can maintain and customise message templates
- [ ] Important dates are visible to members in the portal
- [x] Per-camp weekly member reminders (seven types) run on the ADR-089 Node path with per-type toggles default off and a weekly send ledger (PLA-1214; job unarmed until scheduled)
- [x] Reminders go to each open published event's participants separately; the weekly ledger is per event, so two events in the same week each send once and a retry sends nothing new; profile-wide photo reminders send once per member per week across events (playa-0i3qp.11.4.4)
- [x] Reminder recipients that readiness covers are projected from the event readiness set (`fetchEventMemberReadiness`), not a separate outstanding query: onboarding (any item), payment (`dues`/`rv_fees`), documents (`waiver`), logistics (`arrival`/`departure`/`transport`). Everything else a reminder sends is a named exempt nudge with a reason in `EXEMPT_REMINDER_TYPES` (`payment_balance`, `documents_other_required`, `logistics_bike_rental`, `logistics_cook_clean`, both photo types, `attendance_nudge`), and the job reports sends per nudge. The same emails send as before; the job stays unarmed (PLA-1227)
- [x] Per-camp scheduled kitchen prep briefings run on the ADR-089 Node path with opt-in + recipient settings (default off) and a daily send ledger claimed before the AI call (PLA-1215; job unarmed until scheduled)
- [x] Each published event whose dates cover its own local day gets its own kitchen briefing from that event's menu and headcount; the daily ledger is per event (playa-0i3qp.11.4.4)
- [x] Resend contact setup and sync take an event or year scope: an event's participants sync under that event's own segments and properties (suffixed with the event slug's letters and digits and the event id's first 8 hex digits, so two events never share a segment or property; the suffix is stored at setup and reused by sync, so a later slug rename keeps the setup keys), a year without events syncs as before but only for the configured camp year, and an ambiguous year is 409 `EVENT_REQUIRED`. Each scope's segment ids merge into the integration metadata without overwriting another scope's; a sync cursor is bound to its scope (playa-0i3qp.11.4.13)
- [x] An admin device push can target one event: it reaches that event's member-visible participants only, never a same-year sibling's, and an event outside the camp is 404. Without an event the push stays camp-wide; a year is refused, since the whole camp and one event are different audiences. The push log records the event and history filters by it, and member logistics notices for admins carry the event (playa-0i3qp.11.4.10)
- [x] Application-audit digests reach camp admins when interviews desync from bookings (PLA-1218; soft-dispatched when Vault is armed)
- [x] Google admin Calendar token health runs on the ADR-089 Node path: refresh within 48h, warn the token owner on failure or 48h–7d expiry (PLA-1216; job unarmed; Edge cron-token-expiry removed)

## Waffles web update and delivery boundaries

The cutover uses 15-second polling only while a page is visible, with focus/reconnect and immediate
successful-write refresh. Member notification inbox reads are pinned to the verified recipient;
initial history is not re-announced as new notifications. This replaces browser legacy subscriptions,
not the independently retained mobile deployment. Google calendar launch awaits provider approval
and is deferred for Waffles; it was not part of the legacy live experience. Provider sender/queue
ownership and actual member notice delivery remain operational gates in the
[readiness runbook](../../docs/runbooks/waffles-final-cutover-readiness.md).
See [decision 044](../decisions/044-waffles-cutover-open-decisions.md).

## Camp sender identity

- [x] Camps with a dedicated mail service can retain their configured sender identity.
- [x] Camp sender configuration is respected when ordinary mail and retries are sent.
- [ ] Wafflecamp sender delivery and inbound applicant replies are accepted operationally.

## Related

- [Decision: Public application receipts](../decisions/059-public-application-receipts.md)
- [BRC public applications](../../apps/brc-pickleball-club/context/intent/feature-public-applications.md)
- [BRC administration](../../apps/brc-pickleball-club/context/intent/feature-admin-portal.md)

- [Decision: Shared camp portal components](../decisions/058-shared-camp-portal-components.md)

- [Decision: Configurable email adapters](../decisions/057-configurable-email-adapters.md)
- [Pattern: Configurable email receiving](../knowledge/patterns/configurable-email-receiving.md)

- [Decision: Per-camp SES senders](../decisions/055-per-camp-ses-senders.md)

- [Decision: Inbound application replies](../decisions/053-inbound-application-replies.md)


- [Decision: Durable broadcast preparation](../decisions/052-durable-broadcast-preparation.md)

- [Decision: Mobile notification inbox](../decisions/048-mobile-notification-inbox.md)

- [Decision: Waffles cutover open decisions](../decisions/044-waffles-cutover-open-decisions.md)

- [Project Intent](project-intent.md)
- [Decision: Email and Notification Providers](../decisions/008-email-and-notifications.md)
- [Feature: Membership Lifecycle](feature-membership-lifecycle.md)
- [Feature: Reporting and Audit](feature-reporting-and-audit.md)
- [Pattern: Background Queue Work](../knowledge/patterns/background-queue-work.md)
- [Decision: Scheduled Jobs That Need Node Run on services/api](../decisions/031-node-scheduled-jobs-via-api.md)

## Status
- **Updated**: 2026-11-19 (reminder recipients bound to readiness; exempt nudges named, PLA-1227)
- **Updated**: 2026-11-09 (Resend contact setup and sync scoped to events, playa-0i3qp.11.4.13)
- **Updated**: 2026-11-09 (admin push audience and logistics notices scoped to events, playa-0i3qp.11.4.10)
- **Updated**: 2026-11-03 (reminders and kitchen briefing scoped to events, playa-0i3qp.11.4.4)
- **Updated**: 2026-10-13 (original-photo reminder eligibility and weekly deduplication)
- **Created**: 2026-07-29 (Phase: Intent)
- **Updated**: 2026-09-17 (PLA-1218 application-audit admin digests)
- **Status**: Active (already implemented)
