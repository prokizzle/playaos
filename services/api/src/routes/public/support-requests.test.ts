import { Hono } from "hono";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@playa-os/portal-data/email/send-support-request", () => ({ sendSupportRequestEmail: vi.fn() }));

import { sendSupportRequestEmail } from "@playa-os/portal-data/email/send-support-request";

import { errorHandler } from "../../middleware/error-handler";
import { publicRouter } from "./index";

const app = new Hono();
app.onError(errorHandler);
app.route("/api/public", publicRouter);

const VALID = {
  name: "Ada",
  email: "ada@example.com",
  subject: "Cannot sign in",
  message: "Redirect loop on sign-in.",
};

// The limiter is module state, so each request gets its own address unless a test sets one.
let nextIp = 1;
const post = (body: unknown, ip = `10.0.0.${nextIp++}`) =>
  app.request("/api/public/support-requests", {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-forwarded-for": ip },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });

beforeEach(() => {
  vi.mocked(sendSupportRequestEmail).mockReset().mockResolvedValue(true);
});

describe("POST /api/public/support-requests", () => {
  it("accepts an anonymous request", async () => {
    const res = await post({ ...VALID, camp: "dusty-llamas" });
    expect(res.status).toBe(202);
    expect(await res.json()).toEqual({ ok: true });
    expect(sendSupportRequestEmail).toHaveBeenCalledWith({ ...VALID, camp: "dusty-llamas" });
  });

  it("accepts an email at the length limits", async () => {
    expect((await post({ ...VALID, email: `${"a".repeat(64)}@${"b".repeat(63)}.co.uk` })).status).toBe(202);
  });

  it("ignores a recipient in the body", async () => {
    await post({ ...VALID, to: "victim@example.com" });
    expect(sendSupportRequestEmail).toHaveBeenCalledWith(VALID);
  });

  it.each([
    ["malformed JSON", "{"],
    ["a missing name", { ...VALID, name: "" }],
    ["an invalid email", { ...VALID, email: "nope" }],
    ["an email with a 65-character local part", { ...VALID, email: `${"a".repeat(65)}@example.com` }],
    ["an email with a 64-character domain label", { ...VALID, email: `ada@${"b".repeat(64)}.com` }],
    ["a line break in the email", { ...VALID, email: "ada@example.com\nBcc: v@example.com" }],
    ["a long name", { ...VALID, name: "a".repeat(101) }],
    ["a long subject", { ...VALID, subject: "a".repeat(201) }],
    ["a short message", { ...VALID, message: "short" }],
    ["a long message", { ...VALID, message: "a".repeat(5001) }],
    ["a camp that is not a slug", { ...VALID, camp: "x] Re: [y" }],
    ["a long camp", { ...VALID, camp: "a".repeat(31) }],
  ])("rejects %s", async (_label, body) => {
    expect((await post(body)).status).toBe(400);
    expect(sendSupportRequestEmail).not.toHaveBeenCalled();
  });

  it("returns 503, not success, when the message was not queued", async () => {
    vi.mocked(sendSupportRequestEmail).mockResolvedValue(false);
    const res = await post(VALID);
    expect(res.status).toBe(503);
    expect(await res.json()).not.toHaveProperty("ok");
  });

  it("limits one address to 20 requests per window", async () => {
    for (let i = 0; i < 20; i++) expect((await post(VALID, "10.9.9.9")).status).toBe(202);
    expect((await post(VALID, "10.9.9.9")).status).toBe(429);
    expect(sendSupportRequestEmail).toHaveBeenCalledTimes(20);
  });
});
