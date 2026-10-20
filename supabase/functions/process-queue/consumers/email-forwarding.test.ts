// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
const { awsFetch } = vi.hoisted(() => ({ awsFetch: vi.fn() }));
vi.mock("https://esm.sh/aws4fetch@1", () => ({
  AwsClient: class {
    fetch = awsFetch;
  },
}));
import { processEmailMessage } from "./email";

const fetchMock = vi.fn();
const insert = vi.fn();
const supabase = { from: () => ({ insert }) };
const message = {
  orgId: "org-1", emailType: "interview_reply_forward", from: "info@example.com",
  to: "interviewer@example.com", subject: "Reply", html: "<p>Text</p>",
  replyTo: "applicant@example.com",
  idempotencyKey: "application-reply/test", sendBefore: "2026-10-16T23:00:00Z",
};
beforeEach(() => {
  vi.resetAllMocks();
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-10-16T00:00:00Z"));
  vi.stubGlobal("Deno", { env: { get: (key: string) => key === "RESEND_API_KEY" ? "fixture-key" : undefined } });
  vi.stubGlobal("fetch", fetchMock);
  fetchMock.mockResolvedValue({ ok: true, json: async () => ({ id: "sent-id" }) });
  insert.mockResolvedValue({ error: null });
  awsFetch.mockResolvedValue({ ok: true, json: async () => ({ MessageId: "ses-id" }) });
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });
describe("keyed forwarding worker", () => {
  it("sends the stable key to Resend", async () => {
    await processEmailMessage(message, supabase as never);
    expect(fetchMock).toHaveBeenCalledWith("https://api.resend.com/emails", expect.objectContaining({
      headers: expect.objectContaining({ "Idempotency-Key": message.idempotencyKey }),
    }));
  });
  it("preserves the applicant Reply-To in the actual provider request", async () => {
    await processEmailMessage(message, supabase as never);
    expect(JSON.parse(fetchMock.mock.calls[0][1].body).reply_to).toBe("applicant@example.com");
  });
  it("keeps uncertain sends on the keyed queue path rather than dropping the key into generic retries", async () => {
    fetchMock.mockRejectedValue(new Error("response lost"));
    await expect(processEmailMessage(message, supabase as never)).rejects.toThrow("response lost");
    expect(insert).not.toHaveBeenCalled();
  });
  it("does not send after the idempotency deadline", async () => {
    vi.setSystemTime(new Date("2026-10-17T00:00:00Z"));
    await expect(processEmailMessage(message, supabase as never)).rejects.toThrow("deadline");
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

function setWorkerKeys(keys: Record<string, string>) {
  vi.stubGlobal("Deno", { env: { get: (key: string) => keys[key] } });
}
it("uses the dedicated reply key without enabling global Resend delivery", async () => {
  setWorkerKeys({ RESEND_APPLICATION_REPLIES_API_KEY: "reply-key" });
  await processEmailMessage(message, supabase as never);
  expect(fetchMock).toHaveBeenCalledWith(
    "https://api.resend.com/emails",
    expect.objectContaining({
      headers: expect.objectContaining({
        Authorization: "Bearer reply-key",
        "Idempotency-Key": message.idempotencyKey,
      }),
    }),
  );
  expect(awsFetch).not.toHaveBeenCalled();
});
it("keeps ordinary messages on SES when only the reply credential is configured", async () => {
  setWorkerKeys({
    RESEND_APPLICATION_REPLIES_API_KEY: "reply-key",
    AWS_ACCESS_KEY_ID_SES: "test-access",
    AWS_SECRET_ACCESS_KEY_SES: "test-secret",
  });
  await processEmailMessage(
    { ...message, emailType: "member_approved", idempotencyKey: undefined, sendBefore: undefined },
    supabase as never,
  );
  expect(awsFetch).toHaveBeenCalledWith(
    "https://email.us-east-1.amazonaws.com/v2/email/outbound-emails",
    expect.anything(),
  );
  expect(fetchMock).not.toHaveBeenCalled();
});
it("prefers the reply credential while preserving the legacy global override for ordinary mail", async () => {
  setWorkerKeys({ RESEND_APPLICATION_REPLIES_API_KEY: "reply-key", RESEND_API_KEY: "global-key" });
  await processEmailMessage(message, supabase as never);
  await processEmailMessage(
    { ...message, emailType: "member_approved", idempotencyKey: undefined, sendBefore: undefined },
    supabase as never,
  );
  expect(fetchMock.mock.calls[0][1].headers.Authorization).toBe("Bearer reply-key");
  expect(fetchMock.mock.calls[1][1].headers.Authorization).toBe("Bearer global-key");
});
it.each([undefined, ""])("fails closed for reply forwards without a stable key (%s)", async (idempotencyKey) => {
  await expect(processEmailMessage({ ...message, idempotencyKey }, supabase as never)).rejects.toThrow("key");
  expect(fetchMock).not.toHaveBeenCalled();
  expect(awsFetch).not.toHaveBeenCalled();
});
it("does not silently use a global account when the explicitly configured reply key is blank", async () => {
  setWorkerKeys({ RESEND_APPLICATION_REPLIES_API_KEY: " ", RESEND_API_KEY: "global-key" });
  await expect(processEmailMessage(message, supabase as never)).rejects.toThrow("Resend");
  expect(fetchMock).not.toHaveBeenCalled();
  expect(awsFetch).not.toHaveBeenCalled();
});
