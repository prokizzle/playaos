import { describe, expect, it } from "vitest";

import { signWebhookBody } from "./sign";
import { createHmac } from "node:crypto";

describe("signWebhookBody", () => {
  it("returns the sha256=<hex> HMAC of the raw body", () => {
    const secret = "whsec_test";
    const body = JSON.stringify({ event: "application.status_changed", eventId: "e1" });

    const expectedHex = createHmac("sha256", secret).update(body).digest("hex");
    expect(signWebhookBody(secret, body)).toBe(`sha256=${expectedHex}`);
  });

  it("is deterministic for the same secret + body", () => {
    const a = signWebhookBody("s", "{}");
    const b = signWebhookBody("s", "{}");
    expect(a).toBe(b);
  });

  it("changes with a different secret", () => {
    const body = "{}";
    expect(signWebhookBody("secret-a", body)).not.toBe(signWebhookBody("secret-b", body));
  });

  it("changes with a different body", () => {
    const secret = "s";
    expect(signWebhookBody(secret, '{"a":1}')).not.toBe(signWebhookBody(secret, '{"a":2}'));
  });
});
