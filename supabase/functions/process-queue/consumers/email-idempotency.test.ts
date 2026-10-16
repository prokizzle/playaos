import { describe, expect, it } from "vitest";
import { keyedEmailOptions } from "./email-idempotency";

describe("keyed forwarding retry limits", () => {
  const now = Date.parse("2026-10-16T00:00:00Z");
  const message = { idempotencyKey: "application-reply/123", sendBefore: "2026-10-16T23:00:00Z" };
  it("preserves legacy queue behavior for unkeyed emails", () => {
    expect(keyedEmailOptions({}, undefined, now)).toBeUndefined();
  });
  it("reuses the stable key on retries", () => {
    expect(keyedEmailOptions(message, "test", now)).toBe(message.idempotencyKey);
    expect(keyedEmailOptions(message, "test", now + 60000)).toBe(message.idempotencyKey);
  });
  it("never falls back to SES for keyed sends", () => {
    expect(() => keyedEmailOptions(message, undefined, now)).toThrow();
  });
  it.each([undefined, "invalid", "2026-10-16T00:00:00Z"])("fails closed on missing/invalid/expired deadline %s", (sendBefore) => {
    expect(() => keyedEmailOptions({ ...message, sendBefore }, "test", now)).toThrow();
  });
});
