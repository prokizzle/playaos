# SES Email Migration — Phase 1 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace Resend + QStash email delivery with AWS SES + SQS + Lambda + Pinpoint for better deliverability.

**Architecture:** sendEmail() publishes to SQS (replacing QStash), a Lambda consumer reads SQS and sends via SES with a Pinpoint configuration set for open/click tracking, SES delivery events flow back via SNS → a webhook endpoint that updates email_logs.

**Tech Stack:** AWS SDK v3 (@aws-sdk/client-sesv2, @aws-sdk/client-sqs), AWS Lambda (Node.js 20), AWS SNS, Amazon Pinpoint, Next.js API routes

**Note:** This is Phase 1 only (infrastructure). Phase 2 (template audit) and Phase 3 (cleanup of Resend/QStash code) are separate plans. During the transition, both Resend (existing) and SES (new) paths exist — the switchover is controlled by an env var `EMAIL_PROVIDER=ses|resend`.

---

## Pre-Implementation: AWS Infrastructure Setup

These steps are done via AWS Console or CLI, not in the codebase. Document them here so the engineer knows what must exist before code runs.

### AWS Resources to Create

- [ ] **SQS Queue:** `wafflecamp-email-queue`
  - Standard queue, visibility timeout 60s, message retention 4 days
  - DLQ: `wafflecamp-email-dlq` with maxReceiveCount 3
  ```bash
  AWS_PROFILE=ses-sender aws sqs create-queue --queue-name wafflecamp-email-queue \
    --attributes '{
      "VisibilityTimeout": "60",
      "MessageRetentionPeriod": "345600",
      "RedrivePolicy": "{\"deadLetterTargetArn\":\"arn:aws:sqs:us-east-1:<aws-account-id>:wafflecamp-email-dlq\",\"maxReceiveCount\":\"3\"}"
    }'
  ```
  (Create the DLQ first with `aws sqs create-queue --queue-name wafflecamp-email-dlq`)

- [ ] **Pinpoint Configuration Set:** `wafflecamp-email-tracking`
  ```bash
  AWS_PROFILE=ses-sender aws sesv2 create-configuration-set \
    --configuration-set-name wafflecamp-email-tracking
  ```

- [ ] **SNS Topic:** `wafflecamp-ses-events`
  ```bash
  AWS_PROFILE=ses-sender aws sns create-topic --name wafflecamp-ses-events
  ```

- [ ] **Configuration Set Event Destination** (routes SES events to SNS):
  ```bash
  AWS_PROFILE=ses-sender aws sesv2 create-configuration-set-event-destination \
    --configuration-set-name wafflecamp-email-tracking \
    --event-destination-name ses-to-sns \
    --event-destination '{
      "Enabled": true,
      "MatchingEventTypes": ["SEND","DELIVERY","BOUNCE","COMPLAINT","OPEN","CLICK"],
      "SnsDestination": {"TopicArn": "arn:aws:sns:us-east-1:<aws-account-id>:wafflecamp-ses-events"}
    }'
  ```

- [ ] **SNS Subscription** (routes events to our webhook):
  ```bash
  AWS_PROFILE=ses-sender aws sns subscribe \
    --topic-arn arn:aws:sns:us-east-1:<aws-account-id>:wafflecamp-ses-events \
    --protocol https \
    --notification-endpoint https://wafflecamp.com/api/webhooks/ses
  ```

- [ ] **IAM User/Role** for Next.js app: `wafflecamp-email-publisher`
  - Permissions: `sqs:SendMessage` on the email queue only
  - Generate access key for Vercel env vars

- [ ] **Lambda IAM Role:** `wafflecamp-email-sender-role`
  - Permissions: `sqs:ReceiveMessage`, `sqs:DeleteMessage`, `sqs:GetQueueAttributes` on email queue
  - Permissions: `ses:SendEmail`, `ses:SendRawEmail` on `wafflecamp.com` identity
  - Permissions: `logs:CreateLogGroup`, `logs:CreateLogStream`, `logs:PutLogEvents`

---

### Task 1: Install AWS SDK dependencies

**Files:**
- Modify: `package.json`

- [ ] **Step 1: Install AWS SQS client**

```bash
pnpm add @aws-sdk/client-sqs
```

- [ ] **Step 2: Commit**

```bash
git add package.json pnpm-lock.yaml
git commit -m "chore: add @aws-sdk/client-sqs dependency"
```

---

### Task 2: Create SQS email client

**Files:**
- Create: `src/lib/email/sqs-client.ts`

- [ ] **Step 1: Create the SQS client module**

Create `src/lib/email/sqs-client.ts`:

```typescript
import { SendMessageCommand, SQSClient } from "@aws-sdk/client-sqs";

import { logError, logInfo } from "@/lib/errors/logger";

export interface EmailJob {
  type: "email";
  from: string;
  to: string;
  subject: string;
  html?: string;
  text?: string;
  replyTo?: string;
  attachments?: Array<{ content: string; filename: string; contentType?: string }>;
  memberId?: string;
  emailType: string;
  broadcastId?: string;
  emailLogId?: string;
}

let sqsClient: SQSClient | null = null;

function getSqsClient(): SQSClient {
  if (!sqsClient) {
    sqsClient = new SQSClient({
      region: process.env.AWS_SES_REGION || "us-east-1",
      credentials: {
        accessKeyId: process.env.AWS_SES_ACCESS_KEY_ID || "",
        secretAccessKey: process.env.AWS_SES_SECRET_ACCESS_KEY || "",
      },
    });
  }
  return sqsClient;
}

/**
 * Publish an email job to the SQS email queue.
 * The Lambda consumer will read this and send via SES.
 */
export async function publishEmailJob(job: EmailJob): Promise<void> {
  const queueUrl = process.env.AWS_SQS_EMAIL_QUEUE_URL;
  if (!queueUrl) throw new Error("AWS_SQS_EMAIL_QUEUE_URL is not set");

  const client = getSqsClient();

  await client.send(
    new SendMessageCommand({
      QueueUrl: queueUrl,
      MessageBody: JSON.stringify(job),
      MessageAttributes: {
        emailType: { DataType: "String", StringValue: job.emailType },
      },
    }),
  );

  logInfo(`Queued "${job.emailType}" to SQS for ${job.to}`, { action: "publishEmailJob" });
}

/**
 * Publish an email job to SQS, swallowing errors.
 * Use for fire-and-forget operations.
 */
export function publishEmailJobFireAndForget(job: EmailJob): void {
  publishEmailJob(job).catch((err) => {
    logError(err, { action: "publishEmailJobFireAndForget", extra: { emailType: job.emailType, to: job.to } });
  });
}
```

- [ ] **Step 2: Verify it compiles**

Run: `npx biome check src/lib/email/sqs-client.ts && pnpm run build`
Expected: No errors.

- [ ] **Step 3: Commit**

```bash
git add src/lib/email/sqs-client.ts
git commit -m "feat: add SQS email client for publishing email jobs"
```

---

### Task 3: Update sendEmail() to support SES via SQS

**Files:**
- Modify: `src/lib/email/client.ts`

- [ ] **Step 1: Add provider switch to sendEmail()**

In `src/lib/email/client.ts`, replace the QStash import and the job publishing block. The key change: check `EMAIL_PROVIDER` env var to decide whether to use QStash (Resend) or SQS (SES).

Replace the imports at the top:

```typescript
import { render } from "@react-email/render";

import type { EmailType } from "@/lib/contracts/emails";
import { DEFAULT_EMAIL_FROM, DEFAULT_EMAIL_FROM_NAME } from "@/lib/contracts/emails";
import { logError, logInfo } from "@/lib/errors/logger";
import { createClient, createServiceClient } from "@/lib/supabase/server";
```

Replace the try block inside sendEmail (from `const html = await render(react...` to `await publishResendJob(job)`) with:

```typescript
    const html = await render(react, { pretty: false });

    // Write email_log at queue time so we have a record even if delivery fails
    const serviceClient = createServiceClient();
    const { data: emailLog } = await serviceClient
      .from("email_logs")
      .insert({
        user_id: memberId,
        email_type: emailType,
        broadcast_id: broadcastId,
        subject,
        recipient_email: to,
        template_id: templateId ?? emailType,
        template_variables: (templateVariables ?? {}) as Record<string, string>,
        status: "queued",
      })
      .select("id")
      .single();

    const emailPayload = {
      type: "email" as const,
      from: DEFAULT_FROM,
      to,
      subject,
      html,
      emailType,
      ...(memberId && { memberId }),
      ...(broadcastId && { broadcastId }),
      ...(replyTo && { replyTo }),
      ...(emailLog?.id && { emailLogId: emailLog.id }),
      ...(attachments && {
        attachments: attachments.map((a) => ({
          filename: a.filename,
          content: Buffer.isBuffer(a.content) ? a.content.toString("base64") : a.content,
          ...(a.contentType && { contentType: a.contentType }),
        })),
      }),
    };

    if (process.env.EMAIL_PROVIDER === "ses") {
      const { publishEmailJob } = await import("./sqs-client");
      await publishEmailJob(emailPayload);
    } else {
      const { publishResendJob } = await import("@/lib/queue/qstash");
      await publishResendJob(emailPayload);
    }
```

This allows a zero-downtime cutover — flip `EMAIL_PROVIDER=ses` in Vercel env vars to switch.

- [ ] **Step 2: Remove the static QStash imports at top of file**

Remove these lines from the top (they're now dynamic imports inside the function):
```typescript
import type { ResendEmailJob } from "@/lib/queue/qstash";
import { publishResendJob } from "@/lib/queue/qstash";
```

- [ ] **Step 3: Verify build**

Run: `npx biome check --write --unsafe src/lib/email/client.ts && pnpm run build`
Expected: Build succeeds.

- [ ] **Step 4: Commit**

```bash
git add src/lib/email/client.ts
git commit -m "feat: add EMAIL_PROVIDER switch for SES/SQS vs Resend/QStash delivery"
```

---

### Task 4: Create Lambda email sender

**Files:**
- Create: `lambda/email-sender/index.ts`
- Create: `lambda/email-sender/package.json`
- Create: `lambda/email-sender/tsconfig.json`

- [ ] **Step 1: Create Lambda package.json**

Create `lambda/email-sender/package.json`:

```json
{
  "name": "wafflecamp-email-sender",
  "version": "1.0.0",
  "private": true,
  "type": "module",
  "scripts": {
    "build": "esbuild index.ts --bundle --platform=node --target=node20 --outfile=dist/index.mjs --format=esm --external:@aws-sdk/*"
  },
  "dependencies": {
    "@aws-sdk/client-sesv2": "^3.700.0"
  },
  "devDependencies": {
    "@types/aws-lambda": "^8.10.145",
    "esbuild": "^0.24.0",
    "typescript": "^5.7.0"
  }
}
```

- [ ] **Step 2: Create Lambda tsconfig**

Create `lambda/email-sender/tsconfig.json`:

```json
{
  "compilerOptions": {
    "target": "ES2022",
    "module": "ES2022",
    "moduleResolution": "bundler",
    "strict": true,
    "esModuleInterop": true,
    "outDir": "dist"
  },
  "include": ["index.ts"]
}
```

- [ ] **Step 3: Create Lambda handler**

Create `lambda/email-sender/index.ts`:

```typescript
import { SESv2Client, SendEmailCommand } from "@aws-sdk/client-sesv2";
import type { SQSEvent, SQSRecord } from "aws-lambda";

interface EmailJob {
  type: "email";
  from: string;
  to: string;
  subject: string;
  html?: string;
  text?: string;
  replyTo?: string;
  attachments?: Array<{ content: string; filename: string; contentType?: string }>;
  memberId?: string;
  emailType: string;
  broadcastId?: string;
  emailLogId?: string;
}

const ses = new SESv2Client({ region: process.env.AWS_REGION || "us-east-1" });
const CONFIGURATION_SET = process.env.SES_CONFIGURATION_SET || "wafflecamp-email-tracking";

async function sendEmail(job: EmailJob): Promise<void> {
  const command = new SendEmailCommand({
    FromEmailAddress: job.from,
    Destination: { ToAddresses: [job.to] },
    Content: {
      Simple: {
        Subject: { Data: job.subject, Charset: "UTF-8" },
        Body: job.html
          ? { Html: { Data: job.html, Charset: "UTF-8" } }
          : { Text: { Data: job.text ?? "", Charset: "UTF-8" } },
      },
    },
    ConfigurationSetName: CONFIGURATION_SET,
    ...(job.replyTo && { ReplyToAddresses: [job.replyTo] }),
    // Tag with emailType and emailLogId for tracking correlation
    EmailTags: [
      { Name: "emailType", Value: job.emailType },
      ...(job.emailLogId ? [{ Name: "emailLogId", Value: job.emailLogId }] : []),
      ...(job.memberId ? [{ Name: "memberId", Value: job.memberId }] : []),
    ],
  });

  await ses.send(command);
  console.log(`Sent "${job.emailType}" to ${job.to}`);
}

async function processRecord(record: SQSRecord): Promise<void> {
  const job = JSON.parse(record.body) as EmailJob;

  if (job.type !== "email") {
    console.warn(`Unknown job type: ${job.type}, skipping`);
    return;
  }

  await sendEmail(job);
}

export async function handler(event: SQSEvent): Promise<void> {
  const results = await Promise.allSettled(event.Records.map(processRecord));

  const failures = results.filter((r) => r.status === "rejected");
  if (failures.length > 0) {
    console.error(`${failures.length}/${event.Records.length} messages failed:`);
    for (const f of failures) {
      console.error((f as PromiseRejectedResult).reason);
    }
    // Throw to signal SQS to retry failed messages
    // Note: this retries ALL messages in the batch. For partial failure handling,
    // use ReportBatchItemFailures response format instead.
    throw new Error(`${failures.length} email(s) failed to send`);
  }
}
```

- [ ] **Step 4: Commit**

```bash
git add lambda/email-sender/
git commit -m "feat: create Lambda email sender (SQS → SES)"
```

---

### Task 5: Create SES webhook endpoint

**Files:**
- Create: `src/app/api/webhooks/ses/route.ts`

- [ ] **Step 1: Create the webhook route**

Create `src/app/api/webhooks/ses/route.ts`:

```typescript
import { NextResponse } from "next/server";

import { logError, logInfo, logWarning } from "@/lib/errors/logger";
import { createServiceClient } from "@/lib/supabase/server";

interface SnsMessage {
  Type: "SubscriptionConfirmation" | "Notification" | "UnsubscribeConfirmation";
  TopicArn: string;
  Message: string;
  SubscribeURL?: string;
}

interface SesEventRecord {
  eventType: "Send" | "Delivery" | "Bounce" | "Complaint" | "Open" | "Click";
  mail: {
    messageId: string;
    tags?: Record<string, string[]>;
  };
  bounce?: { bounceType: string; bounceSubType: string };
  complaint?: { complaintSubType: string };
}

function getTagValue(tags: Record<string, string[]> | undefined, key: string): string | undefined {
  return tags?.[key]?.[0];
}

export async function POST(request: Request) {
  const body = await request.text();
  let message: SnsMessage;

  try {
    message = JSON.parse(body) as SnsMessage;
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  // Handle SNS subscription confirmation
  if (message.Type === "SubscriptionConfirmation" && message.SubscribeURL) {
    logInfo("Confirming SNS subscription", { action: "webhooks:ses", extra: { topicArn: message.TopicArn } });
    await fetch(message.SubscribeURL);
    return NextResponse.json({ confirmed: true });
  }

  if (message.Type !== "Notification") {
    return NextResponse.json({ skipped: true });
  }

  // Parse the SES event from the SNS notification
  let event: SesEventRecord;
  try {
    event = JSON.parse(message.Message) as SesEventRecord;
  } catch {
    logWarning("Failed to parse SES event from SNS message", { action: "webhooks:ses" });
    return NextResponse.json({ error: "Invalid SES event" }, { status: 400 });
  }

  const emailLogId = getTagValue(event.mail.tags, "emailLogId");
  if (!emailLogId) {
    // No emailLogId tag — can't correlate to our logs
    return NextResponse.json({ skipped: true, reason: "no emailLogId tag" });
  }

  const supabase = createServiceClient();
  const now = new Date().toISOString();

  switch (event.eventType) {
    case "Send":
      await supabase.from("email_logs").update({ status: "sent", sent_at: now }).eq("id", emailLogId);
      break;

    case "Delivery":
      await supabase.from("email_logs").update({ status: "delivered" }).eq("id", emailLogId);
      break;

    case "Bounce":
      await supabase
        .from("email_logs")
        .update({
          status: "bounced",
          error: `${event.bounce?.bounceType}: ${event.bounce?.bounceSubType}`,
        })
        .eq("id", emailLogId);
      logWarning(`Email bounced: ${event.bounce?.bounceType}`, {
        action: "webhooks:ses.bounce",
        extra: { emailLogId },
      });
      break;

    case "Complaint":
      await supabase
        .from("email_logs")
        .update({ status: "complained", error: event.complaint?.complaintSubType ?? "complaint" })
        .eq("id", emailLogId);
      logWarning("Email complaint received", { action: "webhooks:ses.complaint", extra: { emailLogId } });
      break;

    case "Open":
      await supabase.from("email_logs").update({ opened_at: now }).eq("id", emailLogId);
      break;

    case "Click":
      await supabase.from("email_logs").update({ clicked_at: now }).eq("id", emailLogId);
      break;

    default:
      logInfo(`Unhandled SES event type: ${event.eventType}`, { action: "webhooks:ses" });
  }

  return NextResponse.json({ processed: true, eventType: event.eventType });
}
```

- [ ] **Step 2: Verify build**

Run: `npx biome check --write --unsafe src/app/api/webhooks/ses/route.ts && pnpm run build`
Expected: Build succeeds.

- [ ] **Step 3: Commit**

```bash
git add src/app/api/webhooks/ses/route.ts
git commit -m "feat: add SES webhook endpoint for delivery/open/click tracking via SNS"
```

---

### Task 6: Remove contact_delete calls (dropping Resend Contacts)

**Files:**
- Modify: `src/app/(portal)/admin/members/actions.ts`
- Modify: `src/app/(public)/delete-account/actions.ts`
- Modify: `src/app/(public)/account/delete/actions.ts`
- Modify: `src/lib/analytics/destinations/resend.ts`

- [ ] **Step 1: Remove contact_delete from members/actions.ts**

In `src/app/(portal)/admin/members/actions.ts`, find lines 474-475:
```typescript
const { publishResendJobFireAndForget } = await import("@/lib/queue/qstash");
publishResendJobFireAndForget({ type: "contact_delete", email: profile.email });
```

Remove both lines (or replace with a comment: `// Resend contacts removed — no contact sync needed`).

- [ ] **Step 2: Remove contact_delete from delete-account/actions.ts**

In `src/app/(public)/delete-account/actions.ts`, remove the import and the `publishResendJob` call for contact_delete.

- [ ] **Step 3: Remove contact_delete from account/delete/actions.ts**

In `src/app/(public)/account/delete/actions.ts`, remove the import and the `publishResendJobFireAndForget` call for contact_delete.

- [ ] **Step 4: Remove Resend contact upsert from analytics**

In `src/lib/analytics/destinations/resend.ts`, remove or comment out the `publishResendJobFireAndForget` call for `contact_upsert`. This was the Resend contact sync — no longer needed.

- [ ] **Step 5: Verify build and tests**

Run: `pnpm run build && pnpm test`
Expected: Build succeeds, all tests pass.

- [ ] **Step 6: Commit**

```bash
git add src/app/(portal)/admin/members/actions.ts src/app/(public)/delete-account/actions.ts src/app/(public)/account/delete/actions.ts src/lib/analytics/destinations/resend.ts
git commit -m "feat: remove Resend contact sync calls (dropping contact management)"
```

---

### Task 7: Add env vars to Vercel and deploy Lambda

- [ ] **Step 1: Add env vars to Vercel**

Via Vercel Dashboard or CLI, add to Production + Preview:
- `EMAIL_PROVIDER=ses` (or `resend` to keep old behavior)
- `AWS_SES_REGION=us-east-1`
- `AWS_SQS_EMAIL_QUEUE_URL=<queue URL from Task 0>`
- `AWS_SES_ACCESS_KEY_ID=<from IAM user>`
- `AWS_SES_SECRET_ACCESS_KEY=<from IAM user>`
- `AWS_SES_CONFIGURATION_SET=wafflecamp-email-tracking`

- [ ] **Step 2: Build and deploy Lambda**

```bash
cd lambda/email-sender
pnpm install
pnpm run build
```

Deploy via AWS CLI:
```bash
cd dist
zip -r ../function.zip index.mjs
cd ..
AWS_PROFILE=ses-sender aws lambda create-function \
  --function-name wafflecamp-email-sender \
  --runtime nodejs20.x \
  --handler index.handler \
  --role arn:aws:iam::<aws-account-id>:role/wafflecamp-email-sender-role \
  --zip-file fileb://function.zip \
  --timeout 30 \
  --environment 'Variables={SES_CONFIGURATION_SET=wafflecamp-email-tracking}'
```

- [ ] **Step 3: Connect Lambda to SQS**

```bash
AWS_PROFILE=ses-sender aws lambda create-event-source-mapping \
  --function-name wafflecamp-email-sender \
  --event-source-arn arn:aws:sqs:us-east-1:<aws-account-id>:wafflecamp-email-queue \
  --batch-size 1
```

- [ ] **Step 4: Commit**

```bash
git add lambda/
git commit -m "feat: Lambda email sender build and deployment scripts"
```

---

### Task 8: Final verification and PR

- [ ] **Step 1: Run full lint**

Run: `npx biome check src/lib/email/ src/app/api/webhooks/ses/`
Expected: No errors.

- [ ] **Step 2: Run full build**

Run: `pnpm run build`
Expected: Build succeeds.

- [ ] **Step 3: Run tests**

Run: `pnpm test`
Expected: All tests pass.

- [ ] **Step 4: Test the SES path**

Set `EMAIL_PROVIDER=ses` locally. Send a test email. Verify:
1. Message appears in SQS queue
2. Lambda picks it up and sends via SES
3. Email arrives in inbox
4. SNS events update email_logs (delivered, opened, clicked)

- [ ] **Step 5: Create PR**

Branch: `feat/ses-email-migration`

PR title: `feat: SES email migration with SQS queue and Pinpoint tracking`

PR body should reference the spec and include:
- Architecture diagram from spec
- Test plan: send test email, verify SQS → Lambda → SES → inbox → SNS → email_logs
- Cutover plan: flip `EMAIL_PROVIDER=ses` in Vercel env vars
- Rollback plan: flip back to `EMAIL_PROVIDER=resend`
