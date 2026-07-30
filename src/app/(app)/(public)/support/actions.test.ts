import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ sendSupportRequestEmail: vi.fn() }));

vi.mock("@playa-os/portal-data/email/support-request", () => ({
  sendSupportRequestEmail: mocks.sendSupportRequestEmail,
}));

import { submitSupportRequest } from "./actions";

/**
 * The support form is UNAUTHENTICATED (PLA-492), so validation here is the only thing standing
 * between a stranger and our support inbox. These tests pin the bounds rather than the happy
 * path, because the happy path is the part that would obviously be noticed if it broke.
 */

function form(fields: Record<string, string>): FormData {
  const fd = new FormData();
  for (const [k, v] of Object.entries(fields)) fd.set(k, v);
  return fd;
}

const VALID = {
  name: "Ada Lovelace",
  email: "ada@example.com",
  subject: "Cannot sign in",
  message: "I get a redirect loop when I try to sign in to my camp portal.",
};

beforeEach(() => {
  vi.clearAllMocks();
  mocks.sendSupportRequestEmail.mockResolvedValue({ success: true });
});

describe("submitSupportRequest", () => {
  it("sends a valid request", async () => {
    const result = await submitSupportRequest(form(VALID));

    expect(result).toEqual({ success: true });
    expect(mocks.sendSupportRequestEmail).toHaveBeenCalledWith(VALID);
  });

  it("trims whitespace before sending", async () => {
    await submitSupportRequest(form({ ...VALID, name: "  Ada  ", email: "  ada@example.com  " }));

    // Untrimmed input would put leading spaces into the replyTo header.
    expect(mocks.sendSupportRequestEmail).toHaveBeenCalledWith(
      expect.objectContaining({ name: "Ada", email: "ada@example.com" }),
    );
  });

  it.each([
    ["name", { name: "" }, /name/i],
    ["email", { email: "not-an-email" }, /valid email/i],
    ["subject", { subject: "" }, /subject/i],
    ["message", { message: "too short" }, /more detail/i],
  ])("rejects a bad %s without sending", async (_field, override, expected) => {
    const result = await submitSupportRequest(form({ ...VALID, ...override }));

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toMatch(expected);
    // The important half: nothing reaches the inbox.
    expect(mocks.sendSupportRequestEmail).not.toHaveBeenCalled();
  });

  it("bounds every field so a single request cannot post an unbounded body", async () => {
    // Without the max() caps a stranger can push megabytes straight into an email.
    for (const [field, len] of [
      ["name", 101],
      ["email", 255],
      ["subject", 201],
      ["message", 5001],
    ] as const) {
      mocks.sendSupportRequestEmail.mockClear();
      const oversized = field === "email" ? `${"a".repeat(len - 12)}@example.com` : "a".repeat(len);
      const result = await submitSupportRequest(form({ ...VALID, [field]: oversized }));

      expect(result.success, `${field} at ${len} chars must be rejected`).toBe(false);
      expect(mocks.sendSupportRequestEmail).not.toHaveBeenCalled();
    }
  });

  it("does not leak the provider error to the visitor", async () => {
    mocks.sendSupportRequestEmail.mockResolvedValue({
      success: false,
      error: "Resend: domain playaos-internal.example not verified (key re_abc123)",
    });

    const result = await submitSupportRequest(form(VALID));

    expect(result.success).toBe(false);
    if (!result.success) {
      // Provider errors can name internal addresses, domains and key prefixes.
      expect(result.error).not.toMatch(/resend|re_abc123|internal/i);
      expect(result.error).toMatch(/email us directly/i);
    }
  });
});
