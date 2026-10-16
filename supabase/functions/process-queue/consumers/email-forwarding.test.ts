// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("https://esm.sh/aws4fetch@1", () => ({ AwsClient: vi.fn() }));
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
