import { describe, expect, it } from "vitest";

// Opt-in: only runs when a LocalStack SQS URL is provided. Publishes a synthetic SES
// event to SNS, then asserts the message is receivable + deletable on the events queue.
const QUEUE = process.env.SES_EVENTS_SQS_URL;
const TOPIC = process.env.SES_EVENTS_SNS_ARN;
const ENDPOINT = process.env.AWS_ENDPOINT_URL ?? "http://localhost:4566";
const run = QUEUE && TOPIC ? describe : describe.skip;

run("process-ses-events (LocalStack)", () => {
  it("delivers a Bounce event through SNS→SQS with raw delivery", async () => {
    const snsMod = "@aws-sdk/client-sns";
    const sqsMod = "@aws-sdk/client-sqs";
    const { SNSClient, PublishCommand } = await import(/* @vite-ignore */ snsMod);
    const { SQSClient, ReceiveMessageCommand, DeleteMessageCommand } = await import(/* @vite-ignore */ sqsMod);
    const sns = new SNSClient({ endpoint: ENDPOINT, region: "us-east-1" });
    const sqs = new SQSClient({ endpoint: ENDPOINT, region: "us-east-1" });

    const event = {
      eventType: "Bounce",
      mail: { messageId: "it-msg-1", sendingAccountId: "000000000000" },
      bounce: { bounceType: "Permanent", timestamp: new Date().toISOString(), bouncedRecipients: [{ emailAddress: "x@y.com" }] },
    };
    await sns.send(new PublishCommand({ TopicArn: TOPIC, Message: JSON.stringify(event) }));

    // Poll the queue (raw delivery → body is the event JSON directly)
    let body: string | undefined;
    for (let i = 0; i < 10 && !body; i++) {
      const res = await sqs.send(new ReceiveMessageCommand({ QueueUrl: QUEUE, MaxNumberOfMessages: 1, WaitTimeSeconds: 1 }));
      const m = res.Messages?.[0];
      if (m?.ReceiptHandle) {
        body = m.Body;
        await sqs.send(new DeleteMessageCommand({ QueueUrl: QUEUE, ReceiptHandle: m.ReceiptHandle }));
      }
    }
    expect(body).toBeTruthy();
    expect(JSON.parse(body ?? "{}").mail.messageId).toBe("it-msg-1");
  });
});
