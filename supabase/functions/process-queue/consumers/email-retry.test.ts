import { describe, expect, it, vi } from "vitest";

import { handleSendFailure, recordEmailRetry } from "./email-retry";

function client(insert: ReturnType<typeof vi.fn>) {
  return { from: vi.fn().mockReturnValue({ insert }) };
}

const params = {
  orgId: "org-1",
  to: "member@example.com",
  subject: "Welcome",
  replyTo: "reply-123@inbound.example.com",
  html: "<p>Hello</p>",
  emailType: "welcome",
  errorMessage: "SES API error 500",
};

describe("recordEmailRetry", () => {
  it("inserts a pending email_retries row with the stored content and returns true", async () => {
    const insert = vi.fn().mockResolvedValue({ error: null });
    const supabase = client(insert);

    const ok = await recordEmailRetry(supabase, params);

    expect(ok).toBe(true);
    expect(supabase.from).toHaveBeenCalledWith("email_retries");
    expect(insert).toHaveBeenCalledWith(
      expect.objectContaining({
        org_id: "org-1",
        recipient_address: "member@example.com",
        reply_to: "reply-123@inbound.example.com",
        subject: "Welcome",
        html: "<p>Hello</p>",
        email_type: "welcome",
        status: "pending",
        retry_count: 0,
        last_smtp_message: "SES API error 500",
      }),
    );
  });

  it("schedules the retry in the future", async () => {
    const insert = vi.fn().mockResolvedValue({ error: null });

    await recordEmailRetry(client(insert), params);

    const row = insert.mock.calls[0][0];
    expect(typeof row.next_retry_at).toBe("string");
    expect(new Date(row.next_retry_at as string).getTime()).toBeGreaterThan(Date.now());
  });

  it("returns false when the insert fails so the caller can rethrow for pgmq redelivery", async () => {
    const insert = vi.fn().mockResolvedValue({ error: { message: "db unavailable" } });

    const ok = await recordEmailRetry(client(insert), params);

    expect(ok).toBe(false);
  });
});

describe("handleSendFailure", () => {
  const base = { loggable: true, orgId: "org-1", to: "m@example.com", subject: "s", html: "<p>x</p>", emailType: "welcome" };

  it("records a retry and returns true (ack) for a loggable send with content", async () => {
    const insert = vi.fn().mockResolvedValue({ error: null });
    const supabase = client(insert);

    const ok = await handleSendFailure(supabase, base, new Error("SES 500"));

    expect(ok).toBe(true);
    expect(insert).toHaveBeenCalledWith(
      expect.objectContaining({ recipient_address: "m@example.com", last_smtp_message: "SES 500" }),
    );
  });

  it("returns false (rethrow → pgmq) for a non-loggable send without recording", async () => {
    const insert = vi.fn();

    const ok = await handleSendFailure(client(insert), { ...base, loggable: false }, new Error("x"));

    expect(ok).toBe(false);
    expect(insert).not.toHaveBeenCalled();
  });

  it("returns false (rethrow → pgmq) when there is no re-sendable content", async () => {
    const insert = vi.fn();

    const ok = await handleSendFailure(client(insert), { ...base, html: "" }, new Error("x"));

    expect(ok).toBe(false);
    expect(insert).not.toHaveBeenCalled();
  });

  it("returns false (rethrow, not ack) when the retry insert itself fails — never loses the message", async () => {
    const insert = vi.fn().mockResolvedValue({ error: { message: "db down" } });

    const ok = await handleSendFailure(client(insert), base, new Error("x"));

    expect(ok).toBe(false);
  });
});
