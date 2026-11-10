import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ verify: vi.fn(), s3: vi.fn(), fetch: vi.fn(), svix: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("sns-validator", () => ({
  default: class {
    validate = mocks.verify;
  },
}));
vi.mock("@aws-sdk/client-s3", () => ({
  S3Client: class {
    send = mocks.s3;
  },
  GetObjectCommand: class {
    constructor(readonly input: unknown) {}
  },
}));
vi.mock("@playa-os/portal-infra/webhooks/resend", () => ({ verifyResendWebhook: mocks.svix }));

import { getReceivingAdapter } from "./adapters";

const emailId = "33333333-3333-4333-8333-333333333333";
const mime =
  "From: Applicant <applicant@example.com>\r\nTo: forged@example.org\r\nSubject: Hello\r\nContent-Type: text/plain; charset=utf-8\r\n\r\nMy reply";
const receipt = {
  notificationType: "Received",
  mail: {
    messageId: "ses-message-1",
    commonHeaders: { from: ['"Applicant" <applicant@example.com>'], subject: "Hello" },
  },
  receipt: {
    recipients: ["reply-22222222-2222-4222-8222-222222222222@inbound.example.com"],
    action: { type: "S3", bucketName: "incoming", objectKey: "replies/ses-message-1" },
  },
};
const topic = "arn:aws:sns:us-east-1:123456789012:incoming";
const sns = {
  Type: "Notification",
  TopicArn: topic,
  Message: JSON.stringify(receipt),
  SigningCertURL: "https://sns.us-east-1.amazonaws.com/SimpleNotificationService-abc.pem",
  SignatureVersion: "1",
};
const sesConfig = { region: "us-east-1", topicArn: topic, bucket: "incoming", prefix: "replies/" };
beforeEach(() => {
  vi.resetAllMocks();
  vi.stubGlobal("fetch", mocks.fetch);
  mocks.verify.mockImplementation((event, cb) => cb(null, event));
  mocks.s3.mockResolvedValue({
    ContentLength: mime.length,
    Body: { transformToByteArray: async () => Buffer.from(mime) },
  });
});

describe("receiving adapters", () => {
  it("rejects unsupported providers", () => expect(() => getReceivingAdapter("smtp")).toThrow());
  it("normalizes signed Resend metadata and retrieves only the matching body", async () => {
    mocks.svix.mockReturnValue({
      type: "email.received",
      data: {
        email_id: emailId,
        from: "Applicant <applicant@example.com>",
        to: ["reply@example.com"],
        subject: "Hello",
      },
    });
    mocks.fetch.mockResolvedValue({ ok: true, json: async () => ({ id: emailId, text: "My reply" }) });
    const result = await getReceivingAdapter("resend").receive("{}", new Headers(), {
      apiKey: "key",
      webhookSecret: "secret",
    });
    expect(result).toMatchObject({
      provider: "resend",
      messageId: emailId,
      recipients: ["reply@example.com"],
    });
    expect(mocks.fetch).not.toHaveBeenCalled();
    expect(await result?.loadBody?.()).toBe("My reply");
    expect(mocks.fetch).toHaveBeenCalledWith(
      `https://api.resend.com/emails/receiving/${emailId}`,
      expect.objectContaining({ headers: { Authorization: "Bearer key" } }),
    );
  });
  it("rejects an invalid Resend signature before fetching", async () => {
    mocks.svix.mockReturnValue(null);
    await expect(
      getReceivingAdapter("resend").receive("{}", new Headers(), { apiKey: "key", webhookSecret: "secret" }),
    ).rejects.toMatchObject({ status: 401 });
    expect(mocks.fetch).not.toHaveBeenCalled();
  });
  it("normalizes SES from a verified SNS event and a pinned S3 object, using envelope recipients", async () => {
    const result = await getReceivingAdapter("ses").receive(JSON.stringify(sns), new Headers(), sesConfig);
    expect(result).toMatchObject({
      provider: "ses",
      messageId: "ses-message-1",
      from: '"Applicant" <applicant@example.com>',
      recipients: receipt.receipt.recipients,
    });
    expect(mocks.s3).not.toHaveBeenCalled();
    expect(await result?.loadBody?.()).toBe("My reply");
    expect(mocks.s3).toHaveBeenCalledWith(
      expect.objectContaining({ input: expect.objectContaining({ Bucket: "incoming", Key: "replies/ses-message-1" }) }),
      expect.anything(),
    );
  });
  it.each([
    { ...sns, TopicArn: "arn:aws:sns:us-east-1:123456789012:other" },
    { ...sns, SigningCertURL: "https://attacker.example/cert.pem" },
    { ...sns, SigningCertUrl: "https://attacker.example/cert.pem" },
  ])("rejects unconfigured SNS authorities before certificate or storage requests", async (event) => {
    await expect(
      getReceivingAdapter("ses").receive(JSON.stringify(event), new Headers(), sesConfig),
    ).rejects.toMatchObject({ status: 401 });
    expect(mocks.verify).not.toHaveBeenCalled();
    expect(mocks.s3).not.toHaveBeenCalled();
  });
  it("rejects invalid SNS signatures before storage access", async () => {
    mocks.verify.mockImplementation((_event, cb) => cb(new Error("bad signature")));
    await expect(
      getReceivingAdapter("ses").receive(JSON.stringify(sns), new Headers(), sesConfig),
    ).rejects.toMatchObject({ status: 401 });
    expect(mocks.s3).not.toHaveBeenCalled();
  });
  it.each([
    { ...receipt, receipt: { ...receipt.receipt, action: { ...receipt.receipt.action, bucketName: "other" } } },
    {
      ...receipt,
      receipt: { ...receipt.receipt, action: { ...receipt.receipt.action, objectKey: "replies/another-message" } },
    },
  ])("rejects event-selected storage locations", async (event) => {
    await expect(
      getReceivingAdapter("ses").receive(
        JSON.stringify({ ...sns, Message: JSON.stringify(event) }),
        new Headers(),
        sesConfig,
      ),
    ).rejects.toMatchObject({ status: 400 });
    expect(mocks.s3).not.toHaveBeenCalled();
  });
  it("rejects oversized MIME before parsing", async () => {
    mocks.s3.mockResolvedValue({ ContentLength: 2_000_000 });
    const result = await getReceivingAdapter("ses").receive(JSON.stringify(sns), new Headers(), sesConfig);
    await expect(result?.loadBody?.()).rejects.toMatchObject({ status: 413 });
  });
});
