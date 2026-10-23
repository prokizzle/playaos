// src/lib/email/resend-broadcasts.test.ts
import { beforeEach, describe, expect, it, vi } from "vitest";

const mockContactCreate = vi.fn();
const mockBroadcastCreate = vi.fn();
const mockLogError = vi.fn();
const mockLogWarning = vi.fn();
const mockLogInfo = vi.fn();

vi.mock("@/lib/email/resend-client", () => ({
  getResend: () => ({
    contacts: { create: mockContactCreate },
    broadcasts: { create: mockBroadcastCreate },
  }),
  enqueueResend: <T>(fn: () => Promise<T>) => fn(),
}));

vi.mock("@/lib/errors/logger", () => ({
  logError: (...args: unknown[]) => mockLogError(...args),
  logWarning: (...args: unknown[]) => mockLogWarning(...args),
  logInfo: (...args: unknown[]) => mockLogInfo(...args),
}));

import { createAndSendBroadcast, ensureContactsInAudience } from "./resend-broadcasts";

describe("ensureContactsInAudience", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    process.env.RESEND_AUDIENCE_ID = "aud_persistent";
    mockContactCreate.mockResolvedValue({ data: { id: "contact_1" }, error: null });
  });

  it("adds contacts to the persistent audience", async () => {
    const contacts = [
      { email: "alice@example.com", firstName: "Alice" },
      { email: "bob@example.com", firstName: "Bob" },
    ];

    const result = await ensureContactsInAudience(contacts);

    expect(result.audienceId).toBe("aud_persistent");
    expect(mockContactCreate).toHaveBeenCalledTimes(2);
    expect(mockContactCreate).toHaveBeenCalledWith({
      audienceId: "aud_persistent",
      email: "alice@example.com",
      firstName: "Alice",
    });
  });

  it("throws when RESEND_AUDIENCE_ID is not configured", async () => {
    delete process.env.RESEND_AUDIENCE_ID;

    await expect(ensureContactsInAudience([{ email: "a@b.com", firstName: "A" }])).rejects.toThrow(
      "RESEND_AUDIENCE_ID is not configured",
    );
  });

  it("continues when individual contact fails, warning (not erroring) so a transient blip doesn't page Sentry", async () => {
    mockContactCreate
      .mockResolvedValueOnce({
        data: null,
        error: { message: "Unable to fetch data. The request could not be resolved." },
      })
      .mockResolvedValueOnce({ data: { id: "c2" }, error: null });

    const result = await ensureContactsInAudience([
      { email: "bad@", firstName: "Bad" },
      { email: "good@example.com", firstName: "Good" },
    ]);

    expect(result.audienceId).toBe("aud_persistent");
    expect(mockContactCreate).toHaveBeenCalledTimes(2);
    // A per-contact transient failure is non-fatal and best-effort — warn only. See WAFFLES-ADMIN-8A.
    expect(mockLogError).not.toHaveBeenCalled();
    expect(mockLogWarning).toHaveBeenCalledWith(
      "Unable to fetch data. The request could not be resolved.",
      expect.objectContaining({ action: "ensureContactsInAudience" }),
    );
  });
});

describe("createAndSendBroadcast", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockBroadcastCreate.mockResolvedValue({ data: { id: "bc_123" }, error: null });
  });

  it("maps audienceId to segmentId and uses send:true", async () => {
    const result = await createAndSendBroadcast({
      name: "Test Broadcast",
      audienceId: "aud_123",
      subject: "Welcome!",
      html: "<h1>Hi</h1>",
    });

    expect(result.broadcastId).toBe("bc_123");
    expect(mockBroadcastCreate).toHaveBeenCalledWith({
      name: "Test Broadcast",
      segmentId: "aud_123",
      from: expect.stringContaining("@"),
      replyTo: "info@wafflecamp.com",
      subject: "Welcome!",
      html: "<h1>Hi</h1>",
      text: "Hi",
      send: true,
    });
  });

  it("passes segmentId directly when provided", async () => {
    await createAndSendBroadcast({
      name: "Test",
      segmentId: "seg_456",
      subject: "Hi",
      html: "<p>hello</p>",
    });

    expect(mockBroadcastCreate).toHaveBeenCalledWith(expect.objectContaining({ segmentId: "seg_456" }));
  });

  it("uses explicit text when provided", async () => {
    await createAndSendBroadcast({
      name: "Test",
      audienceId: "aud_123",
      subject: "Hi",
      html: "<h1>Hello</h1>",
      text: "Custom plain text",
    });

    expect(mockBroadcastCreate).toHaveBeenCalledWith(expect.objectContaining({ text: "Custom plain text" }));
  });

  it("generates plain text from HTML when text not provided", async () => {
    await createAndSendBroadcast({
      name: "Test",
      audienceId: "aud_123",
      subject: "Hi",
      html: "<p>Hello</p><br/><p>World &amp; friends</p>",
    });

    const call = mockBroadcastCreate.mock.calls[0][0];
    expect(call.text).toContain("Hello");
    expect(call.text).toContain("World & friends");
    expect(call.text).not.toContain("<");
  });

  it("throws when broadcast creation fails", async () => {
    mockBroadcastCreate.mockResolvedValue({ data: null, error: { message: "Invalid segment" } });

    await expect(
      createAndSendBroadcast({ name: "Test", audienceId: "bad", subject: "Hi", html: "<p>hi</p>" }),
    ).rejects.toThrow("Failed to create broadcast");
  });

  it("uses 'unknown error' fallback when createError has no message (line 127 ?? branch)", async () => {
    mockBroadcastCreate.mockResolvedValue({ data: null, error: {} });

    await expect(
      createAndSendBroadcast({ name: "Test", audienceId: "bad", subject: "Hi", html: "<p>hi</p>" }),
    ).rejects.toThrow("Failed to create broadcast: unknown error");
  });

  it("throws when neither segmentId nor audienceId provided", async () => {
    await expect(createAndSendBroadcast({ name: "Test", subject: "Hi", html: "<p>hi</p>" })).rejects.toThrow(
      "either segmentId or audienceId is required",
    );
  });
});
