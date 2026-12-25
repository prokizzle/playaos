import { describe, expect, it } from "vitest";

import { isSensitiveKey, REDACTED, redactSecrets, redactString } from "./redact";

describe("redactSecrets", () => {
  it("leaves ordinary fields alone", () => {
    expect(redactSecrets({ action: "submit", userId: "u-1", count: 3 })).toEqual({
      action: "submit",
      userId: "u-1",
      count: 3,
    });
  });

  it("redacts keys that name a credential", () => {
    expect(
      redactSecrets({
        token: "t",
        accessToken: "a",
        refresh_token: "r",
        password: "p",
        clientSecret: "s",
        authorization: "Bearer x",
        cookie: "sb=1",
        apiKey: "k",
        "x-api-key": "k2",
        otp: "123456",
      }),
    ).toEqual({
      token: REDACTED,
      accessToken: REDACTED,
      refresh_token: REDACTED,
      password: REDACTED,
      clientSecret: REDACTED,
      authorization: REDACTED,
      cookie: REDACTED,
      apiKey: REDACTED,
      "x-api-key": REDACTED,
      otp: REDACTED,
    });
  });

  it("redacts nested objects and arrays", () => {
    expect(
      redactSecrets({ outer: { headers: { Authorization: "Bearer x", accept: "json" } }, list: [{ secret: 1 }] }),
    ).toEqual({
      outer: { headers: { Authorization: REDACTED, accept: "json" } },
      list: [{ secret: REDACTED }],
    });
  });

  it("redacts bearer tokens and Axiom tokens inside string values", () => {
    expect(redactSecrets({ note: "sent Bearer abc.def.ghi to upstream", raw: "xaat-12345678-aaaa" })).toEqual({
      note: `sent Bearer ${REDACTED} to upstream`,
      raw: REDACTED,
    });
  });

  it("masks Axiom tokens and JWTs embedded anywhere in a string", () => {
    const jwt = "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJ1LTEifQ.c2lnbmF0dXJl";
    expect(redactString(`ingest with xaat-1234-abcd failed`)).toBe(`ingest with ${REDACTED} failed`);
    expect(redactString(`session ${jwt} expired`)).toBe(`session ${REDACTED} expired`);
    expect(redactSecrets({ note: `auth=${jwt}` })).toEqual({ note: `auth=${REDACTED}` });
  });

  it("redacts jwt, session, signature, code and otp-style keys", () => {
    expect(
      redactSecrets({ jwt: "j", sessionId: "s", signature: "g", code: "oauth", otpCode: "123456", idToken: "i" }),
    ).toEqual({
      jwt: REDACTED,
      sessionId: REDACTED,
      signature: REDACTED,
      code: REDACTED,
      otpCode: REDACTED,
      idToken: REDACTED,
    });
  });

  it("does not over-redact keys that only mention a token", () => {
    expect(isSensitiveKey("tokenExpiresAt")).toBe(false);
    expect(isSensitiveKey("hasToken")).toBe(false);
    expect(isSensitiveKey("statusCode")).toBe(false);
    expect(isSensitiveKey("errorCode")).toBe(false);
    expect(redactSecrets({ tokenExpiresAt: "2026-01-01", hasToken: true, statusCode: 500 })).toEqual({
      tokenExpiresAt: "2026-01-01",
      hasToken: true,
      statusCode: 500,
    });
  });

  it("survives circular references without throwing", () => {
    const value: Record<string, unknown> = { name: "loop" };
    value.self = value;
    expect(() => redactSecrets(value)).not.toThrow();
    expect((redactSecrets(value) as Record<string, unknown>).self).toBe("[Circular]");
  });

  it("returns primitives unchanged", () => {
    expect(redactSecrets(undefined)).toBeUndefined();
    expect(redactSecrets(5)).toBe(5);
  });

  it("does not mutate its input", () => {
    const input = { password: "p", nested: { token: "t" } };
    redactSecrets(input);
    expect(input).toEqual({ password: "p", nested: { token: "t" } });
  });
});
