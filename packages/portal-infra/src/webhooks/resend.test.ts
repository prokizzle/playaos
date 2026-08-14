import { Webhook } from "svix";
import { describe, expect, it } from "vitest";

import { verifyResendWebhook } from "./resend";

const secret = "whsec_MfKQ9r8GKYqrTwjUPD8ILPZIo2LaLaSw";

function sign(payload: string) {
  const wh = new Webhook(secret);
  const id = "msg_test";
  const timestamp = new Date();
  const signature = wh.sign(id, timestamp, payload);
  return {
    "svix-id": id,
    "svix-timestamp": Math.floor(timestamp.getTime() / 1000).toString(),
    "svix-signature": signature,
  };
}

describe("verifyResendWebhook", () => {
  it("returns the parsed body for a validly signed payload", () => {
    const payload = JSON.stringify({ type: "email.delivered", data: { email_id: "re_123" } });
    const result = verifyResendWebhook(payload, sign(payload), secret);
    expect(result).toEqual({ type: "email.delivered", data: { email_id: "re_123" } });
  });

  it("returns null for a bad signature", () => {
    const payload = JSON.stringify({ type: "email.delivered", data: { email_id: "re_123" } });
    const headers = sign(payload);
    const result = verifyResendWebhook(payload, { ...headers, "svix-signature": "v1,bad" }, secret);
    expect(result).toBeNull();
  });

  it("returns null for a tampered payload", () => {
    const payload = JSON.stringify({ type: "email.delivered", data: { email_id: "re_123" } });
    const headers = sign(payload);
    const tampered = JSON.stringify({ type: "email.delivered", data: { email_id: "re_999" } });
    const result = verifyResendWebhook(tampered, headers, secret);
    expect(result).toBeNull();
  });

  it("returns null for a wrong secret", () => {
    const payload = JSON.stringify({ type: "email.delivered", data: { email_id: "re_123" } });
    const result = verifyResendWebhook(payload, sign(payload), "whsec_WRONGWRONGWRONGWRONGWRONGWRONGWR==");
    expect(result).toBeNull();
  });
});
