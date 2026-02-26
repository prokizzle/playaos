// src/lib/email/resend-broadcasts.test.ts
import { beforeEach, describe, expect, it, vi } from "vitest";

const mockAudienceCreate = vi.fn();
const mockContactCreate = vi.fn();
const mockBroadcastCreate = vi.fn();
const mockBroadcastSend = vi.fn();

vi.mock("@/lib/email/resend-client", () => ({
  getResend: () => ({
    audiences: { create: mockAudienceCreate },
    contacts: { create: mockContactCreate },
    broadcasts: { create: mockBroadcastCreate, send: mockBroadcastSend },
  }),
  enqueueResend: <T>(fn: () => Promise<T>) => fn(),
}));

import { createAndSendBroadcast, createAudienceWithContacts } from "./resend-broadcasts";

describe("createAudienceWithContacts", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockAudienceCreate.mockResolvedValue({ data: { id: "aud_123" }, error: null });
    mockContactCreate.mockResolvedValue({ data: { id: "contact_1" }, error: null });
  });

  it("creates an audience and adds contacts", async () => {
    const contacts = [
      { email: "alice@example.com", firstName: "Alice" },
      { email: "bob@example.com", firstName: "Bob" },
    ];

    const result = await createAudienceWithContacts("Test Batch", contacts);

    expect(result.audienceId).toBe("aud_123");
    expect(mockAudienceCreate).toHaveBeenCalledWith({ name: "Test Batch" });
    expect(mockContactCreate).toHaveBeenCalledTimes(2);
    expect(mockContactCreate).toHaveBeenCalledWith({
      audienceId: "aud_123",
      email: "alice@example.com",
      firstName: "Alice",
    });
  });

  it("throws when audience creation fails", async () => {
    mockAudienceCreate.mockResolvedValue({ data: null, error: { message: "Rate limited" } });

    await expect(createAudienceWithContacts("Test", [{ email: "a@b.com", firstName: "A" }])).rejects.toThrow(
      "Failed to create audience",
    );
  });

  it("continues when individual contact fails", async () => {
    mockContactCreate
      .mockResolvedValueOnce({ data: null, error: { message: "Bad email" } })
      .mockResolvedValueOnce({ data: { id: "c2" }, error: null });

    const result = await createAudienceWithContacts("Test", [
      { email: "bad@", firstName: "Bad" },
      { email: "good@example.com", firstName: "Good" },
    ]);

    expect(result.audienceId).toBe("aud_123");
    expect(mockContactCreate).toHaveBeenCalledTimes(2);
  });
});

describe("createAndSendBroadcast", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockBroadcastCreate.mockResolvedValue({ data: { id: "bc_123" }, error: null });
    mockBroadcastSend.mockResolvedValue({ data: { id: "bc_123" }, error: null });
  });

  it("creates and sends a broadcast", async () => {
    const result = await createAndSendBroadcast({
      audienceId: "aud_123",
      subject: "Welcome!",
      html: "<h1>Hi</h1>",
    });

    expect(result.broadcastId).toBe("bc_123");
    expect(mockBroadcastCreate).toHaveBeenCalledWith({
      audienceId: "aud_123",
      from: expect.stringContaining("@"),
      replyTo: "info@wafflecamp.com",
      subject: "Welcome!",
      html: "<h1>Hi</h1>",
    });
    expect(mockBroadcastSend).toHaveBeenCalledWith("bc_123");
  });

  it("throws when broadcast creation fails", async () => {
    mockBroadcastCreate.mockResolvedValue({ data: null, error: { message: "Invalid audience" } });

    await expect(createAndSendBroadcast({ audienceId: "bad", subject: "Hi", html: "<p>hi</p>" })).rejects.toThrow(
      "Failed to create broadcast",
    );
  });

  it("throws when broadcast send fails", async () => {
    mockBroadcastSend.mockResolvedValue({ data: null, error: { message: "Send failed" } });

    await expect(createAndSendBroadcast({ audienceId: "aud_123", subject: "Hi", html: "<p>hi</p>" })).rejects.toThrow(
      "Failed to send broadcast",
    );
  });
});
