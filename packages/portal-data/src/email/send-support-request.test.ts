import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ enqueue: vi.fn(), isQueueEnabled: vi.fn(), logError: vi.fn() }));

vi.mock("@playa-os/queue", () => ({ enqueue: mocks.enqueue, isQueueEnabled: mocks.isQueueEnabled }));
vi.mock("@playa-os/portal-infra/errors/logger", () => ({ logError: mocks.logError }));

import { sendSupportRequestEmail } from "./send-support-request";

const INPUT = {
  name: "Ada",
  email: "ada@example.com",
  subject: "Cannot sign in",
  message: "Redirect loop on sign-in.",
};

beforeEach(() => {
  mocks.enqueue.mockReset().mockResolvedValue({ msgId: 1 });
  mocks.isQueueEnabled.mockReset().mockReturnValue(true);
  mocks.logError.mockReset();
  vi.stubEnv("CONTACT_EMAIL", "owner@example.org");
  for (const name of ["EMAIL_FROM_NAME", "EMAIL_FROM", "SUPPORT_INBOX_EMAIL"]) vi.stubEnv(name, "");
});

afterEach(() => vi.unstubAllEnvs());

describe("sendSupportRequestEmail", () => {
  it("queues an org-less email to CONTACT_EMAIL that replies to the requester", async () => {
    expect(await sendSupportRequestEmail(INPUT)).toBe(true);

    expect(mocks.enqueue).toHaveBeenCalledWith("email", {
      type: "email",
      to: "owner@example.org",
      subject: "[Support] Cannot sign in",
      emailType: "support_request",
      html: expect.stringContaining("Redirect loop on sign-in."),
      from: "PlayaOS <info@playaos.app>",
      orgId: "",
      replyTo: "ada@example.com",
      retryCount: 0,
    });
  });

  it("prefers the private SUPPORT_INBOX_EMAIL and keeps it out of the message", async () => {
    vi.stubEnv("SUPPORT_INBOX_EMAIL", "private@example.org\n");
    await sendSupportRequestEmail(INPUT);
    const payload = mocks.enqueue.mock.calls[0]?.[1];
    expect(payload.to).toBe("private@example.org");
    expect(payload.html).not.toContain("private@example.org");
  });

  it("names the camp in the subject", async () => {
    await sendSupportRequestEmail({ ...INPUT, camp: "dusty-llamas" });
    expect(mocks.enqueue.mock.calls[0]?.[1].subject).toBe("[Support: dusty-llamas] Cannot sign in");
  });

  it("uses the sender ordinary PlayaOS mail is configured with", async () => {
    vi.stubEnv("EMAIL_FROM_NAME", "PlayaOS Support");
    vi.stubEnv("EMAIL_FROM", "support@playaos.app\n");
    vi.stubEnv("SES_FROM_EMAIL", "noreply@playaos.local");
    await sendSupportRequestEmail(INPUT);
    expect(mocks.enqueue.mock.calls[0]?.[1].from).toBe("PlayaOS Support <support@playaos.app>");
  });

  it("strips line breaks from header values", async () => {
    await sendSupportRequestEmail({
      ...INPUT,
      subject: "Hi\r\nBcc: victim@example.com",
      email: "ada@example.com\nCc: victim@example.com",
    });
    const payload = mocks.enqueue.mock.calls[0]?.[1];
    expect(payload.subject).toBe("[Support] Hi Bcc: victim@example.com");
    expect(payload.replyTo).not.toMatch(/[\r\n]/);
  });

  it("escapes markup in the message", async () => {
    await sendSupportRequestEmail({ ...INPUT, message: '<img src=x onerror="alert(1)">' });
    const { html } = mocks.enqueue.mock.calls[0]?.[1] ?? {};
    expect(html).not.toContain("<img src=x");
    expect(html).toContain("&lt;img src=x");
  });

  it.each(["", "info@example.com"])("refuses to send when CONTACT_EMAIL is %j", async (contact) => {
    vi.stubEnv("CONTACT_EMAIL", contact);
    expect(await sendSupportRequestEmail(INPUT)).toBe(false);
    expect(mocks.enqueue).not.toHaveBeenCalled();
    expect(mocks.logError).toHaveBeenCalledOnce();
  });

  it("fails and logs when the email queue is disabled", async () => {
    mocks.isQueueEnabled.mockReturnValue(false);
    expect(await sendSupportRequestEmail(INPUT)).toBe(false);
    expect(mocks.enqueue).not.toHaveBeenCalled();
    expect(mocks.logError).toHaveBeenCalledOnce();
  });

  it("fails and logs when the enqueue fails", async () => {
    mocks.enqueue.mockRejectedValue(new Error("queue down"));
    expect(await sendSupportRequestEmail(INPUT)).toBe(false);
    expect(mocks.logError).toHaveBeenCalledOnce();
  });
});
