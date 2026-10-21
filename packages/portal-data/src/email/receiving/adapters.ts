import "server-only";

import { GetObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { verifyResendWebhook } from "@playa-os/portal-infra/webhooks/resend";
import { NodeHttpHandler } from "@smithy/node-http-handler";
import { simpleParser } from "mailparser";
import MessageValidator from "sns-validator";
import { z } from "zod";

import { type ReceivingAdapter, ReceivingError } from "./types";

const awsCredentials = z.object({
  accessKeyId: z.string().min(1),
  secretAccessKey: z.string().min(1),
  sessionToken: z.string().min(1).optional(),
});
const resendConfig = z.object({ apiKey: z.string().trim().min(1), webhookSecret: z.string().trim().min(1) });
const sesConfig = z.object({
  region: z.string().regex(/^[a-z]{2}-[a-z]+-\d$/),
  topicArn: z.string().regex(/^arn:aws:sns:[a-z0-9-]+:\d{12}:[A-Za-z0-9_-]+$/),
  bucket: z.string().min(3),
  prefix: z.string().min(1),
  credentials: awsCredentials.optional(),
});
const resendEvent = z.object({
  type: z.literal("email.received"),
  data: z.object({
    email_id: z.string().uuid(),
    from: z.string().max(1000),
    to: z.array(z.string().email()).min(1).max(50),
    subject: z.string().max(2000),
  }),
});
const sesEvent = z.object({
  notificationType: z.literal("Received"),
  mail: z.object({
    messageId: z.string().regex(/^[A-Za-z0-9_-]{1,256}$/),
    source: z.string().optional(),
    commonHeaders: z
      .object({ from: z.array(z.string()).min(1).max(1), subject: z.string().max(2000).optional() })
      .optional(),
  }),
  receipt: z.object({
    recipients: z.array(z.string().email()).min(1).max(50),
    action: z.object({ type: z.literal("S3"), bucketName: z.string(), objectKey: z.string() }),
  }),
});
const MAX_MIME_BYTES = 1_048_576;
const snsValidator = new MessageValidator();

const resendAdapter: ReceivingAdapter = {
  async receive(raw, headers, credentials) {
    const config = resendConfig.safeParse(credentials);
    if (!config.success) throw new ReceivingError("Receiving integration is invalid", 503);
    const verified = verifyResendWebhook(
      raw,
      {
        "svix-id": headers.get("svix-id") ?? "",
        "svix-timestamp": headers.get("svix-timestamp") ?? "",
        "svix-signature": headers.get("svix-signature") ?? "",
      },
      config.data.webhookSecret,
    );
    if (verified === null) throw new ReceivingError("Invalid signature", 401);
    const parsed = resendEvent.safeParse(verified);
    if (!parsed.success) throw new ReceivingError("Invalid received email", 400);
    const event = parsed.data.data;
    return {
      provider: "resend",
      messageId: event.email_id,
      from: event.from,
      recipients: event.to,
      subject: event.subject,
      loadBody: async () => {
        const response = await fetch(`https://api.resend.com/emails/receiving/${event.email_id}`, {
          headers: { Authorization: `Bearer ${config.data.apiKey}` },
          signal: AbortSignal.timeout(10_000),
          redirect: "error",
        });
        if (!response.ok) throw new ReceivingError("Receiving API unavailable", 503);
        const content = z
          .object({
            id: z.literal(event.email_id),
            text: z.string().max(MAX_MIME_BYTES).nullish(),
            html: z.string().max(MAX_MIME_BYTES).nullish(),
          })
          .safeParse(await response.json());
        if (!content.success) throw new ReceivingError("Received content is invalid", 503);
        return content.data.text || content.data.html || "(No message body)";
      },
    };
  },
};

const sesAdapter: ReceivingAdapter = {
  async receive(raw, _headers, credentials) {
    const parsedConfig = sesConfig.safeParse(credentials);
    if (!parsedConfig.success) throw new ReceivingError("Receiving integration is invalid", 503);
    const config = parsedConfig.data;
    const parsed = z
      .object({
        Type: z.enum(["Notification", "SubscriptionConfirmation"]),
        TopicArn: z.literal(config.topicArn),
        Message: z.string(),
        SigningCertURL: z.string().url(),
        SignatureVersion: z.enum(["1", "2"]),
        SubscribeURL: z.string().url().optional(),
      })
      .passthrough()
      .safeParse(JSON.parse(raw));
    if (!parsed.success) throw new ReceivingError("Untrusted SNS notification", 401);
    const event = parsed.data;
    if (Object.hasOwn(event, "SigningCertUrl")) throw new ReceivingError("Untrusted SNS certificate alias", 401);
    const host = `sns.${config.region}.amazonaws.com`;
    if (config.topicArn.split(":")[3] !== config.region)
      throw new ReceivingError("Receiving integration is invalid", 503);
    const cert = new URL(event.SigningCertURL);
    if (
      cert.protocol !== "https:" ||
      cert.hostname !== host ||
      cert.port ||
      cert.username ||
      cert.password ||
      cert.search ||
      cert.hash ||
      !/^\/SimpleNotificationService-[A-Za-z0-9]+\.pem$/.test(cert.pathname)
    )
      throw new ReceivingError("Untrusted SNS certificate", 401);
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(new ReceivingError("SNS verification unavailable", 503)), 10_000);
      snsValidator.validate(event, (error) => {
        clearTimeout(timer);
        if (error) reject(new ReceivingError("Invalid signature", 401));
        else resolve();
      });
    });
    if (event.Type === "SubscriptionConfirmation") {
      const url = event.SubscribeURL ? new URL(event.SubscribeURL) : null;
      if (
        url?.protocol !== "https:" ||
        url.hostname !== host ||
        url.port ||
        url.username ||
        url.password ||
        url.pathname !== "/" ||
        url.searchParams.get("Action") !== "ConfirmSubscription" ||
        url.searchParams.get("TopicArn") !== config.topicArn
      )
        throw new ReceivingError("Invalid subscription confirmation", 400);
      const response = await fetch(url, { redirect: "error", signal: AbortSignal.timeout(10_000) });
      if (!response.ok) throw new ReceivingError("Subscription confirmation failed", 503);
      return null;
    }
    const parsedReceipt = sesEvent.safeParse(JSON.parse(event.Message));
    if (!parsedReceipt.success) throw new ReceivingError("Invalid SES receipt", 400);
    const receipt = parsedReceipt.data;
    const key = config.prefix + receipt.mail.messageId;
    if (receipt.receipt.action.bucketName !== config.bucket || receipt.receipt.action.objectKey !== key)
      throw new ReceivingError("Untrusted received object", 400);
    return {
      provider: "ses",
      messageId: receipt.mail.messageId,
      from: receipt.mail.commonHeaders?.from[0] ?? receipt.mail.source ?? "",
      recipients: receipt.receipt.recipients,
      subject: receipt.mail.commonHeaders?.subject ?? "",
      loadBody: async () => {
        const s3 = new S3Client({
          region: config.region,
          credentials: config.credentials,
          maxAttempts: 1,
          requestHandler: new NodeHttpHandler({ connectionTimeout: 5000, requestTimeout: 10_000 }),
        });
        const object = await s3.send(
          new GetObjectCommand({ Bucket: config.bucket, Key: key, Range: `bytes=0-${MAX_MIME_BYTES}` }),
          { abortSignal: AbortSignal.timeout(10_000) },
        );
        if (object.ContentLength && object.ContentLength > MAX_MIME_BYTES)
          throw new ReceivingError("Received email is too large", 413);
        if (!object.Body) throw new ReceivingError("Received content is unavailable", 503);
        const bytes = await object.Body.transformToByteArray();
        if (bytes.length > MAX_MIME_BYTES) throw new ReceivingError("Received email is too large", 413);
        const mail = await simpleParser(Buffer.from(bytes), {
          skipHtmlToText: true,
          skipTextToHtml: true,
          skipImageLinks: true,
          maxHtmlLengthToParse: MAX_MIME_BYTES,
        });
        return mail.text || (typeof mail.html === "string" ? mail.html : "") || "(No message body)";
      },
    };
  },
};

export function getReceivingAdapter(provider: string): ReceivingAdapter {
  if (provider === "resend") return resendAdapter;
  if (provider === "ses") return sesAdapter;
  throw new ReceivingError("Unsupported receiving provider", 400);
}
