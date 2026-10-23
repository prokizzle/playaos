import { SendMessageCommand, SQSClient } from "@aws-sdk/client-sqs";

import { logError, logInfo } from "@/lib/errors/logger";
import type { EmailJob } from "@/lib/queue/email-queue";

export type { EmailJob };

let sqsClient: SQSClient | null = null;

function getSqsClient(): SQSClient {
  if (!sqsClient) {
    const accessKeyId = process.env.AWS_SES_ACCESS_KEY_ID;
    const secretAccessKey = process.env.AWS_SES_SECRET_ACCESS_KEY;

    if (!accessKeyId || !secretAccessKey) {
      throw new Error("AWS_SES_ACCESS_KEY_ID and AWS_SES_SECRET_ACCESS_KEY must be set to publish to SQS");
    }

    sqsClient = new SQSClient({
      region: process.env.AWS_SES_REGION || "us-east-1",
      credentials: { accessKeyId, secretAccessKey },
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

  logInfo(`Queued "${job.emailType}" to SQS`, {
    action: "publishEmailJob",
    extra: { emailLogId: job.emailLogId, memberId: job.memberId },
  });
}

/**
 * Publish an email job to SQS, swallowing errors.
 * Use for fire-and-forget operations.
 */
export function publishEmailJobFireAndForget(job: EmailJob): void {
  publishEmailJob(job).catch((err) => {
    logError(err, {
      action: "publishEmailJobFireAndForget",
      extra: { emailType: job.emailType, emailLogId: job.emailLogId, memberId: job.memberId },
    });
  });
}
