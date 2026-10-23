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
  memberId?: string;
  emailType: string;
  broadcastId?: string;
  emailLogId?: string;
}

interface SQSBatchResponse {
  batchItemFailures: Array<{ itemIdentifier: string }>;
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
    // Tag with metadata for tracking correlation in SES event notifications
    EmailTags: [
      { Name: "emailType", Value: job.emailType },
      ...(job.emailLogId ? [{ Name: "emailLogId", Value: job.emailLogId }] : []),
      ...(job.memberId ? [{ Name: "memberId", Value: job.memberId }] : []),
      ...(job.broadcastId ? [{ Name: "broadcastId", Value: job.broadcastId }] : []),
    ],
  });

  await ses.send(command);
}

async function processRecord(record: SQSRecord): Promise<void> {
  const job = JSON.parse(record.body) as EmailJob;

  if (job.type !== "email") {
    // biome-ignore lint/suspicious/noConsole: Lambda uses console for CloudWatch logging
    console.warn("Skipping non-email job", { type: job.type, messageId: record.messageId });
    return;
  }

  if (!job.to || !job.subject || !job.from) {
    throw new Error(`Invalid email job: missing required fields (messageId: ${record.messageId})`);
  }

  await sendEmail(job);
}

// Uses ReportBatchItemFailures so only failed messages are retried by SQS,
// preventing duplicate sends for already-succeeded messages in the same batch.
export async function handler(event: SQSEvent): Promise<SQSBatchResponse> {
  const batchItemFailures: Array<{ itemIdentifier: string }> = [];

  for (const record of event.Records) {
    try {
      await processRecord(record);
    } catch (error) {
      // biome-ignore lint/suspicious/noConsole: Lambda uses console for CloudWatch logging
      console.error("Failed to process record", { messageId: record.messageId, error });
      batchItemFailures.push({ itemIdentifier: record.messageId });
    }
  }

  return { batchItemFailures };
}
