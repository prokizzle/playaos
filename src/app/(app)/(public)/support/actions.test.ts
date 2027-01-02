import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ logError: vi.fn(), fetch: vi.fn() }));

vi.mock("@playa-os/portal-infra/errors/logger", () => ({ logError: mocks.logError }));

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

const sentBody = () => JSON.parse(mocks.fetch.mock.calls[0]?.[1].body);

beforeEach(() => {
  mocks.logError.mockReset();
  mocks.fetch.mockReset().mockResolvedValue(new Response("{}", { status: 202 }));
  vi.stubGlobal("fetch", mocks.fetch);
  vi.stubEnv("NEXT_PUBLIC_API_URL", "https://api.test");
  vi.stubEnv("API_URL", "");
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("submitSupportRequest", () => {
  it("prefers the server-only API_URL", async () => {
    vi.stubEnv("API_URL", "https://internal.test");
    await submitSupportRequest(form(VALID));
    expect(mocks.fetch.mock.calls[0]?.[0]).toBe("https://internal.test/api/public/support-requests");
  });

  it("sends a valid request", async () => {
    const result = await submitSupportRequest(form(VALID));

    expect(result).toEqual({ success: true });
    expect(mocks.fetch).toHaveBeenCalledWith(
      "https://api.test/api/public/support-requests",
      expect.objectContaining({ method: "POST", signal: expect.any(AbortSignal) }),
    );
    expect(sentBody()).toEqual(VALID);
  });

  it("passes the camp through", async () => {
    await submitSupportRequest(form({ ...VALID, camp: "dusty-llamas" }));
    expect(sentBody().camp).toBe("dusty-llamas");
  });

  it("drops a tampered camp instead of blocking the visitor", async () => {
    const result = await submitSupportRequest(form({ ...VALID, camp: "x] spoofed\r\nBcc: a@b.c" }));
    expect(result).toEqual({ success: true });
    expect(sentBody()).toEqual(VALID);
  });

  it("trims whitespace before sending", async () => {
    await submitSupportRequest(form({ ...VALID, name: "  Ada  ", email: "  ada@example.com  " }));

    // Untrimmed input would put leading spaces into the replyTo header.
    expect(sentBody()).toMatchObject({ name: "Ada", email: "ada@example.com" });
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
    expect(mocks.fetch).not.toHaveBeenCalled();
  });

  it("bounds every field so a single request cannot post an unbounded body", async () => {
    // Without the max() caps a stranger can push megabytes straight into an email.
    for (const [field, len] of [
      ["name", 101],
      ["email", 255],
      ["subject", 201],
      ["message", 5001],
    ] as const) {
      mocks.fetch.mockClear();
      const oversized = field === "email" ? `${"a".repeat(len - 12)}@example.com` : "a".repeat(len);
      const result = await submitSupportRequest(form({ ...VALID, [field]: oversized }));

      expect(result.success, `${field} at ${len} chars must be rejected`).toBe(false);
      expect(mocks.fetch).not.toHaveBeenCalled();
    }
  });

  it.each([
    ["the API refuses", () => mocks.fetch.mockResolvedValue(new Response("re_abc123 internal", { status: 503 }))],
    ["the API times out", () => mocks.fetch.mockRejectedValue(new DOMException("internal", "TimeoutError"))],
    ["the API URL is unset", () => vi.stubEnv("NEXT_PUBLIC_API_URL", "")],
  ])("logs and shows a generic error when %s", async (_label, arrange) => {
    arrange();
    const result = await submitSupportRequest(form(VALID));

    // The cause can name internal addresses, domains and key prefixes.
    expect(result).toEqual({ success: false, error: "We couldn't send your message. Please email us directly." });
    expect(mocks.logError).toHaveBeenCalledOnce();
  });
});
