import { describe, expect, it } from "vitest";

import { readApplePayloadJwt } from "./payload";

describe("readApplePayloadJwt", () => {
  it("reads Apple's documented JSON wrapper", async () => {
    const req = new Request("https://example.com/webhook", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ payload: "header.payload.sig" }),
    });
    await expect(readApplePayloadJwt(req)).resolves.toBe("header.payload.sig");
  });

  it("reads form-urlencoded payload for local/manual tests", async () => {
    const req = new Request("https://example.com/webhook", {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: "payload=header.payload.sig",
    });
    await expect(readApplePayloadJwt(req)).resolves.toBe("header.payload.sig");
  });

  it("rejects JSON without a payload string", async () => {
    const req = new Request("https://example.com/webhook", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ payload: 1 }),
    });
    await expect(readApplePayloadJwt(req)).rejects.toThrow(/Missing payload/i);
  });
});
