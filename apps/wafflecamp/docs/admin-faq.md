# Admin FAQ

Last reviewed: 2026-05-24

This document answers stakeholder questions about the current Waffles Admin portal. It is written for camp admins, not for implementation planning.

## Account Merging

### Does account merging delete information?

Account merging keeps the selected primary account and deletes the duplicate auth user/profile. Before deleting the duplicate, the merge flow transfers OAuth provider identities from the duplicate account to the primary account, deletes only draft applications owned by the duplicate, and records an audit log with the duplicate email/provider.

The primary account keeps its profile data, role/status, history, and existing relationships. The duplicate account itself is removed.

### What are the downsides?

Merging cannot be undone from the admin UI. Email magic-link sign-in remains tied to the primary account's email address; only OAuth identities are transferred. Admins should confirm the chosen primary account before clicking Confirm Merge, especially when one record has more complete profile or camp-year history.

## Shifts

### Are shifts connected to Google Calendar?

Shift planning is managed in the Waffles Admin shift calendar. Admins can create, bulk create, edit, assign members/shelters, export, and publish shift assignments from `/admin/shifts`.

The shift schedule is not currently synced automatically to Google Calendar. The separate Google Calendar integration is for camp events, travel/birthday sync, and interview scheduling.

## Email

### Does email work?

Yes. The app sends triggered transactional emails through `sendEmail()` / `sendBulkEmails()`. In production, non-attachment emails can route through the SES pipeline when `EMAIL_PROVIDER=ses`; otherwise the app queues email jobs for the Resend-backed path. Attachment emails continue through the Resend queue path because the SES Lambda path does not support attachments.

Meeting invitations and some broadcast flows use Resend audiences/segments. Email delivery is logged in `email_logs`, and admins can inspect delivery/retry surfaces in the admin email pages.

### What are the email limits?

The source of truth is the active provider dashboard and account plan. Historically the Resend setup has been discussed as a 3,000-email-per-month limit; verify the current Resend/SES quotas before large campaign sends. Brevo was part of the stakeholder question set, but it is not integrated into this app.

## Push Notifications

### Does push notification delivery work?

Yes, for members who have the mobile app installed and have an Expo push token saved on their profile. Admins can compose push notifications from `/admin/notifications`, choose an audience segment, and see recent notification history.

Push also runs through the centralized admin notification dispatcher for workflows such as payment nudges and shift assignment publishing. Email and push failures are isolated so one failed channel does not block the other.

### What are the push limits?

The app sends push through the Supabase Edge Function `send-expo-notification`, which calls Expo's push service. Practical limits depend on Expo, APNs/FCM, saved device tokens, user notification permissions, and mobile app state. Failed attempts are logged to `notification_log` for debugging.

## Contacts And Gmail

### Does the portal sync contacts or Gmail?

There is no Gmail mailbox sync and the app does not read or send mail from an admin's Gmail account.

There are two contact-related features:

- Resend contact sync for email broadcasts and segments.
- Optional Google Contacts one-way export from portal member data into the connected admin's Google Contacts.

### What are the limits, costs, and data safety concerns?

Resend sync uses the configured Resend audience and segment IDs. Google Contacts sync requires the admin to connect the Google Contacts scope. The Contacts page sync exports active non-test profiles with role `member` or `admin` into a fixed Google contact group named `Waffles & House Members`.

Google Contacts sync is one-way from the portal to Google Contacts. It searches by email to avoid recreating existing contacts, creates missing contacts, and adds them to the group. It does not import Google contacts back into Waffles Admin.

Costs and API limits depend on the connected Google Cloud and Resend accounts. Access can be disconnected from the Integrations settings. Treat synced contact data as member PII: connect only admin-owned accounts, avoid personal sharing, and disconnect integrations when access is no longer needed.

## Meetings

### Are notifications sent to campers for meetings?

Yes. When an admin creates a meeting, the app creates the meeting/date options and then sends a fire-and-forget Resend broadcast notification. Required meetings use a `[Required]` prefix in the subject. Targeting supports all current-year members, admins via `RESEND_SEGMENT_ADMINS`, and first-time burners via an application/member query.

Meeting delivery is asynchronous. If notification sending fails, the meeting is still created and the failure is logged.

## Calendar

### What happens if an admin links Google Calendar?

Admins can connect Google Calendar from Settings. Calendar integration supports:

- Designating a shared camp calendar for `/admin/calendar`.
- Creating and deleting camp events.
- Syncing birthdays and travel dates to the configured camp calendar.
- Interview scheduling availability and event creation when an interviewer uses Google scheduling.

### What are the privacy implications?

The app requests Google Calendar scopes and stores admin Google tokens for the connected admin. Calendar features use those tokens to read calendar availability/events and write events where needed. The camp calendar setting controls which shared calendar appears in `/admin/calendar`.

Only admins should connect Google accounts intended for camp operations. If an admin does not want the portal to access their calendar data, they should use manual or external-link interview scheduling instead of Google scheduling, and disconnect Google Calendar from Integrations.

## Sanity CMS

### Is Sanity working?

Yes. Marketing pages use Sanity content through `src/lib/sanity/*`, and Sanity Studio is available at `/admin/studio`. The external Storyblok CMS integration has been removed, but `src/lib/storyblok/*` still contains hardcoded default content used by portal/auth/email flows.

The app also supports Sanity preview and revalidation routes. The Sanity webhook route revalidates marketing paths such as `/about`, `/events`, `/gallery`, and `/join` when configured with `SANITY_WEBHOOK_SECRET`.

### What credentials need to transfer?

Transfer or document access for the Sanity project, dataset, Studio access, and any deployment environment variables:

- `NEXT_PUBLIC_SANITY_PROJECT_ID`
- `NEXT_PUBLIC_SANITY_DATASET`
- `SANITY_API_READ_TOKEN`
- `SANITY_WEBHOOK_SECRET`
- `NEXT_PUBLIC_MARKETING_SITE_ENABLED`
- `SANITY_STUDIO_BASE_PATH` for hosted Studio builds
- any Sanity organization/project owner credentials

## Interview Scheduling

### Does interview scheduling work with Calendly?

The portal has built-in interview scheduling and does not require Calendly. Admins can choose one of three scheduling modes:

- Google Calendar: the portal checks availability and creates interview events.
- External scheduling link: the admin can paste a Calendly, Cal.com, or other booking link.
- Manual: applicants are asked to reply with available times.

So Calendly can be used as an external link, but there is no direct Calendly API integration.

## Integrations

### What is connected today?

Current integrations include:

- Supabase Auth, database, Edge Functions, and local dev stack.
- Resend for email sending, broadcasts, inbound/reply handling, and email webhooks.
- Optional SES/SQS/Lambda email pipeline controlled by `EMAIL_PROVIDER=ses`.
- Google Calendar, Drive metadata, and Contacts through admin-granted OAuth scopes.
- Sanity CMS for marketing content and Studio.
- Givebutter webhooks and widget settings.
- Sentry/logging hooks.
- Expo push through Supabase Edge Function.
- Burning Man API for member Playa events/art when `BURNING_MAN_API_KEY` is configured.
- Camp List shared listing support for shelter listings and cross-app auth redirects.

## Camp List

### Is Camp List ours or playa-wide?

Camp List is a shared Wafflecamp-adjacent community classifieds app, not a Waffles Admin module only. Waffles Admin supports cross-app login redirects to `camp-list.example.com` and can create shelter housing listings in the shared Camp List `listings` table.

Waffles acts as an OAuth/auth provider for the connected experience. Camp List content should be treated as broader community classifieds, not only internal camp operations.

## Playa Resources

### How do admins add Playa Resources?

The member Playa Resources page reads rows from the `playa_resources` table and groups them by category. Resources can include title, summary, external URL, icon, category, sort order, and a `first_timer_only` flag.

There is not currently an admin UI for editing these rows. Additions should be made by inserting/updating `playa_resources` records through a migration, seed/update script, or Supabase admin tooling. If the resource should appear only for first-time burners, set `first_timer_only` to true.

When `BURNING_MAN_API_KEY` is configured, the page also shows Burning Man events and art from the Burning Man API. Those are external API results, not manually curated `playa_resources` rows.
