# ADR-0005: Outbound + inbound email via Resend; Sentry for error capture

- Status: Accepted
- Date: 2026-05-14
- Tags: forms, email, observability, vendor

## Context

[ADR-0002] left interest-form persistence as an interim console.log with a
TODO. The camp needs three things today:

1. Each new application emailed to `info@example.org` so
   organizers can review the roster.
2. The applicant gets an immediate confirmation that their submission
   landed, with replies routed to camp leadership.
3. Inbound email sent to the camp's Resend address (for `Reply-To` on
   confirmation emails and for general inquiries) needs to reach the same
   Gmail inbox.

Plus: observability for all three, since the form is a low-traffic but
high-stakes conversion surface — one outage during application season
loses real campers.

Vendor candidates considered:

| Vendor | Why considered | Why not |
|---|---|---|
| **Resend** | Single API for outbound + inbound + webhooks. Modern SDK. Svix-signed webhooks. | Vendor lock-in is real but acceptable for this scope. |
| Postmark | Mature, transactional-first | Two products to wire (Streams + InboundParse), older SDK ergonomics |
| SES + Lambda | Cheap | Operational overhead well above the value for ~40 applicants |
| Gmail SMTP | Free | App-password fragility, deliverability poor, no inbound API |

For observability, `@sentry/nextjs` is the standard for the Next.js
ecosystem. No real competitors at this stack-fit level.

## Decision

**Email**

- Use Resend's Node SDK for both outbound and inbound.
- Outbound on form submission (in `app/actions.ts`, after validation):
  1. `sendOrganizerNotification` — to `ORGANIZER_EMAIL`, `Reply-To: applicant`.
     Subject prefixed with applicant name + playa name. Plain text only.
  2. `sendApplicantConfirmation` — to applicant email,
     `Reply-To: ORGANIZER_EMAIL`. Short friendly note. Plain text only.
  - Both calls fire via `Promise.all`. Failures do **not** roll back the
    form: user always sees success, Sentry captures the failure, organizer
    can replay from the Sentry breadcrumb if needed.
- Inbound webhook at `POST /api/inbound-email`:
  - Verifies Svix signature via `resend.webhooks.verify` (per Resend docs:
    raw request body, never `req.json()`).
  - On `email.received`, fetches the full body via
    `resend.emails.receiving.get`.
  - Forwards via `forwardInboundEmail` to `ORGANIZER_EMAIL` with
    `Reply-To: original sender` so reply-from-Gmail goes back to the camper.
  - Always returns 200 unless signature invalid (400). We don't want
    Resend retrying on bugs in our handler.

**Observability**

- `@sentry/nextjs` v10+, configured via:
  - `instrumentation.ts` registers server and edge configs and re-exports
    `onRequestError = Sentry.captureRequestError` for App Router errors.
  - `sentry.{server,client,edge}.config.ts` — all gracefully no-op when
    `NEXT_PUBLIC_SENTRY_DSN` is unset.
  - `next.config.ts` wrapped with `withSentryConfig`; source-map upload
    skipped locally when `SENTRY_AUTH_TOKEN` is missing.
- `Sentry.withServerActionInstrumentation` wraps the action handler.
- Email helpers and webhook handler call `Sentry.captureException` on
  failure with tags `{ kind: "email" | "webhook", op: "..." }` so alerts
  can route by domain.

**Env vars** (see `.env.example`): `RESEND_API_KEY`, `RESEND_FROM`,
`ORGANIZER_EMAIL`, `RESEND_WEBHOOK_SECRET`, `NEXT_PUBLIC_SENTRY_DSN`,
plus optional `SENTRY_ORG` / `SENTRY_PROJECT` / `SENTRY_AUTH_TOKEN` for CI.

## Consequences

**Positive**

- Application data is now durably delivered (email-as-persistence) without
  standing up a database.
- Single vendor for outbound + inbound, with a single secret to rotate.
- Email failures are visible (Sentry alerts) without being silently
  destructive to the user's submission attempt.
- All three subsystems (action, email, webhook) gracefully no-op when
  their env vars are missing — local dev runs without any vendor accounts.

**Negative / trade-offs**

- **Domain verification required before launch.** Until a domain like
  `brcpickleballclub.com` is verified in Resend, sends only succeed from
  `onboarding@resend.dev` and only to addresses verified on the Resend
  account. Sharing the apply URL publicly before this is wired will
  silently drop confirmation emails.
- **Vendor lock-in.** Migrating off Resend means rewriting the webhook
  verification path and the SDK call sites. Acceptable scope risk.
- **Email is not a database.** If Gmail filters or loses a notification,
  the application is gone. Mitigation: Sentry breadcrumb captures the
  full application payload on email-send failure, so replay is possible.
  If volume grows, revisit with an actual datastore (Airtable, Postgres).

**Operational follow-ups**

1. Verify a sending domain in Resend (DKIM + SPF). Set `RESEND_FROM` to
   `apply@<verified-domain>` or similar.
2. Create the inbound webhook in Resend pointed at
   `https://<deploy-host>/api/inbound-email`. Copy the signing secret to
   `RESEND_WEBHOOK_SECRET`.
3. Create a Sentry project, copy the DSN to `NEXT_PUBLIC_SENTRY_DSN`.
4. (CI/Vercel only) set `SENTRY_ORG`, `SENTRY_PROJECT`, `SENTRY_AUTH_TOKEN`
   so source maps upload on deploy.
5. Smoke-test the form end-to-end against the verified domain before
   sharing the URL.

## Related

- [ADR-0002: Interest form persistence stub](./0002-interest-form-persistence-stub.md) — superseded in part
- `app/actions.ts`, `app/api/inbound-email/route.ts`, `lib/email.ts`
- `sentry.{server,client,edge}.config.ts`, `instrumentation.ts`, `next.config.ts`
