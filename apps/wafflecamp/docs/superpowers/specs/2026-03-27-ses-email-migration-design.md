# SES Email Migration & Template Audit

**Date:** 2026-03-27
**Status:** Approved
**Scope:** Replace Resend with AWS SES + SQS + Lambda + Pinpoint, audit templates for deliverability

## Problem

Resend free tier uses shared IPs with low deliverability — emails land in spam/promotions. Templates also contain patterns (marketing language, heavy images, multiple CTAs) that trigger spam filters independently of the ESP.

## Solution

### Architecture

```
OUTBOUND (sending):
  sendEmail() → render HTML → publish to SQS queue
    → Lambda consumer → SES SendEmail → inbox

INBOUND (tracking):
  SES → Pinpoint events → SNS topic → /api/webhooks/ses
    → update email_logs (delivered, opened, clicked, bounced, complained)

BROADCASTS:
  Broadcast composer → filters profiles from Supabase
    → loops sendEmail() per recipient → same SQS → Lambda → SES path
```

### Phase 1: Infrastructure (SQS + Lambda + SES)

#### AWS Resources

- **SQS queue:** `wafflecamp-email-queue` — standard queue, 30s visibility timeout, 3 max receives before DLQ
- **SQS DLQ:** `wafflecamp-email-dlq` — dead letter queue for failed sends, alarm on depth > 0
- **Lambda:** `wafflecamp-email-sender` — Node.js 20, reads SQS, calls SES SendEmail, 30s timeout
- **SNS topic:** `wafflecamp-ses-events` — receives Pinpoint delivery/engagement events
- **Pinpoint configuration set** on SES — enables open/click tracking via tracking pixels
- **IAM role for Lambda:** SQS read + delete + SES send
- **IAM credentials for Next.js app:** SQS publish only (SendMessage)

#### App Changes

**Create:**
- `src/lib/email/sqs-client.ts` — SQS client + `publishEmailJob()` function
- `src/app/api/webhooks/ses/route.ts` — receives SNS notifications, verifies signature, updates email_logs
- `lambda/email-sender/index.ts` — Lambda handler: parse SQS message, call SES SendEmail
- `lambda/email-sender/package.json` — minimal deps: `@aws-sdk/client-sesv2`

**Modify:**
- `src/lib/email/client.ts` — swap `publishResendJob()` for `publishEmailJob()` from sqs-client
- `src/lib/contracts/emails.ts` — update DEFAULT_EMAIL_FROM if needed

**SQS message format** (matches current QStash job format for easy migration):
```typescript
interface EmailJob {
  type: "email";
  from: string;
  to: string;
  subject: string;
  html: string;
  emailType: string;
  memberId?: string;
  broadcastId?: string;
  replyTo?: string;
  emailLogId?: string;
  attachments?: Array<{ filename: string; content: string; contentType?: string }>;
}
```

**Lambda handler logic:**
1. Parse SQS message body as `EmailJob`
2. Call `SESv2Client.send(new SendEmailCommand({ ... }))` with ConfigurationSet for Pinpoint
3. On success: update email_logs status to "sent" (optional — SNS event will confirm delivery)
4. On failure: throw (SQS retries, then routes to DLQ)

**SNS webhook handler logic:**
1. Verify SNS message signature
2. Handle subscription confirmation (auto-confirm)
3. Parse SES event notification (Delivery, Bounce, Complaint, Open, Click)
4. Update email_logs row: `delivered_at`, `opened_at`, `clicked_at`, or `status: "bounced"/"complained"`

#### Env Vars

**Add to Vercel:**
- `AWS_SES_REGION` — e.g., `us-east-1`
- `AWS_SQS_EMAIL_QUEUE_URL` — SQS queue URL
- `AWS_SES_ACCESS_KEY_ID` — IAM credentials for SQS publish (Next.js app)
- `AWS_SES_SECRET_ACCESS_KEY` — IAM credentials for SQS publish
- `AWS_SES_CONFIGURATION_SET` — Pinpoint config set name
- `AWS_SNS_SES_TOPIC_ARN` — for webhook verification

**Remove after migration:**
- `RESEND_API_KEY`
- `RESEND_WEBHOOK_SECRET`
- `RESEND_AUDIENCE_ID`
- `RESEND_INBOUND_DOMAIN`
- `QSTASH_TOKEN`, `QSTASH_URL`, `QSTASH_CURRENT_SIGNING_KEY`, `QSTASH_NEXT_SIGNING_KEY` (if QStash not used elsewhere)

### Phase 2: Template Audit

Audit all 25 email templates against deliverability checklist. Independent of infrastructure — can be done in parallel.

**Checklist per template:**

| Check | Target |
|-------|--------|
| Text-to-image ratio | 70-80% text |
| Link count | 1-3 max |
| Marketing language | None (no "WELCOME HOME!", emojis, exclamation marks) |
| HTML complexity | Single column, minimal tables |
| From name | Personal ("Rowan from Waffles & House") |
| Subject lines | Utility-focused, no caps/emojis |
| Unsubscribe link | Present, subtle |
| Reply-to | Real address (not noreply@) |

**Priority templates:**
1. `bulk-import-welcome.tsx` — 5% open rate, most-sent email
2. `application-status.tsx` — approval notifications
3. `payment-confirmation.tsx` — payment receipts
4. `shift-reminder.tsx` — shift notifications
5. `broadcast.tsx` — admin broadcasts
6. `base-template.tsx` — affects ALL emails

### Phase 3: Cleanup

**Remove:**
- `src/lib/email/resend-client.ts` — Resend SDK wrapper
- `src/lib/email/resend-contacts.ts` — contact sync (dropping entirely)
- `src/lib/email/resend-broadcasts.ts` — Resend Broadcasts API
- `src/lib/queue/qstash.ts` — QStash client (verify not used elsewhere first)
- `src/app/api/queue/resend/route.ts` — old delivery worker
- `src/app/api/webhooks/resend/route.ts` — old webhook handler

**Update:**
- `CLAUDE.md` — email section (Resend → SES, remove QStash references)
- Vercel env vars — remove Resend + QStash vars

## Prerequisites

- SES production access: ✅ approved, 50K/day limit
- wafflecamp.com: ✅ verified, DKIM active
- AWS `ses-sender` profile: ✅ configured
- Need to create: SQS queue, Lambda, SNS topic, Pinpoint config set, IAM roles

## Out of scope

- Brevo migration (stays for drip sequences)
- Inbound email processing (evaluate separately)
- Email template CMS (Storyblok/Sanity — separate project)
- Custom domain MAIL FROM (can add later for SPF alignment)
