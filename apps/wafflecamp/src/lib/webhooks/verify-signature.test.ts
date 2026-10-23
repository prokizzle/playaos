import { describe, expect, it } from "vitest";

import {
  buildWebhookSignatureFailureContext,
  isWebhookSignatureError,
  verifyGivebutterSignature,
} from "./verify-signature";

describe("verifyGivebutterSignature", () => {
  it("returns true when signature matches secret", () => {
    expect(verifyGivebutterSignature("{}", "my-secret", "my-secret")).toBe(true);
  });

  it("returns false when signature does not match secret", () => {
    expect(verifyGivebutterSignature("{}", "wrong-secret", "my-secret")).toBe(false);
  });

  it("returns false when signature and secret have different byte lengths (catches buffer size mismatch)", () => {
    expect(verifyGivebutterSignature("{}", "short", "much-longer-secret-value")).toBe(false);
  });
});

describe("buildWebhookSignatureFailureContext", () => {
  function buildContext(headers: Record<string, string>, signature: string | null = "v1,test-signature") {
    const request = new Request("https://wafflecamp.com/api/webhooks/resend", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "user-agent": "Resend",
        ...headers,
      },
    });

    return buildWebhookSignatureFailureContext({
      request,
      provider: "resend",
      signatureHeaderName: "svix-signature",
      signature,
      payload: '{"type":"email.received"}',
    });
  }

  it("builds non-secret diagnostics with an upstream correlation id", () => {
    expect(buildContext({ "x-vercel-id": "cle1::abc123" })).toEqual({
      provider: "resend",
      route: "/api/webhooks/resend",
      method: "POST",
      correlationId: "cle1::abc123",
      signatureHeaderName: "svix-signature",
      signaturePresent: true,
      signatureLength: 17,
      payloadLength: 25,
      payloadSha256: expect.stringMatching(/^[a-f0-9]{16}$/),
      contentType: "application/json",
      userAgent: "Resend",
      vercelId: "cle1::abc123",
      requestId: null,
      cfRay: null,
    });
  });

  it("falls back to x-request-id when x-vercel-id is absent", () => {
    expect(buildContext({ "x-request-id": "req-123" })).toEqual(
      expect.objectContaining({
        correlationId: "req-123",
        vercelId: null,
        requestId: "req-123",
        cfRay: null,
      }),
    );
  });

  it("ignores blank correlation headers", () => {
    expect(buildContext({ "x-vercel-id": "  ", "x-request-id": " req-123 " })).toEqual(
      expect.objectContaining({
        correlationId: "req-123",
        vercelId: null,
        requestId: "req-123",
      }),
    );
  });

  it("falls back to cf-ray when Vercel and request ids are absent", () => {
    expect(buildContext({ "cf-ray": "ray-123" })).toEqual(
      expect.objectContaining({
        correlationId: "ray-123",
        vercelId: null,
        requestId: null,
        cfRay: "ray-123",
      }),
    );
  });

  it("generates a correlation id and handles missing signatures", () => {
    expect(buildContext({}, null)).toEqual(
      expect.objectContaining({
        correlationId: expect.any(String),
        signaturePresent: false,
        signatureLength: 0,
        vercelId: null,
        requestId: null,
        cfRay: null,
      }),
    );
  });
});

describe("isWebhookSignatureError", () => {
  it("matches named signature errors", () => {
    const error = new Error("invalid webhook");
    error.name = "SignatureError";

    expect(isWebhookSignatureError(error)).toBe(true);
  });

  it("matches signature verification failure messages", () => {
    expect(isWebhookSignatureError(new Error("signature verification failed"))).toBe(true);
  });

  it("does not match unrelated errors", () => {
    expect(isWebhookSignatureError(new Error("network failed"))).toBe(false);
  });
});
