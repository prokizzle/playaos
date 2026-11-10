import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const log = vi.hoisted(() => ({ warn: vi.fn() }));
vi.mock("./logger", () => ({ logger: { warn: log.warn, info: vi.fn(), error: vi.fn() } }));

import {
  resetWaiverSigningTokenWarningForTests,
  signWaiverSigningToken,
  verifyWaiverSigningToken,
  WAIVER_SIGNING_TOKEN_TTL_SECONDS,
} from "./waiver-signing-token";
import { createHmac } from "node:crypto";

const ORG = "11111111-1111-4111-8111-111111111111";
const APP = "22222222-2222-4222-8222-222222222222";
const OTHER_APP = "33333333-3333-4333-8333-333333333333";
const SECRET = "test-only-embed-signing-secret";

function forge(payload: Record<string, unknown>, secret = SECRET): string {
  const encoded = Buffer.from(JSON.stringify(payload)).toString("base64url");
  return `${encoded}.${createHmac("sha256", secret).update(encoded).digest("base64url")}`;
}

beforeEach(() => {
  vi.stubEnv("EMBED_SIGNING_SECRET", SECRET);
  resetWaiverSigningTokenWarningForTests();
  log.warn.mockReset();
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

describe("waiver signing token (playa-0i3qp.11.74)", () => {
  it("verifies a token for the application it was issued for", () => {
    const token = signWaiverSigningToken(ORG, APP);
    expect(token).not.toBeNull();
    expect(verifyWaiverSigningToken(token as string, ORG, APP)).toBe(true);
  });

  it("rejects a token issued for another application or org", () => {
    const token = signWaiverSigningToken(ORG, OTHER_APP) as string;
    expect(verifyWaiverSigningToken(token, ORG, APP)).toBe(false);
    expect(verifyWaiverSigningToken(signWaiverSigningToken(ORG, APP) as string, OTHER_APP, APP)).toBe(false);
  });

  it("rejects a token after its 24h lifetime", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-11-10T00:00:00Z"));
    const token = signWaiverSigningToken(ORG, APP) as string;
    vi.setSystemTime(new Date(Date.now() + (WAIVER_SIGNING_TOKEN_TTL_SECONDS + 1) * 1000));
    expect(verifyWaiverSigningToken(token, ORG, APP)).toBe(false);
  });

  it("rejects a tampered payload, a foreign key and another purpose", () => {
    const exp = Math.floor(Date.now() / 1000) + 60;
    const [, signature] = (signWaiverSigningToken(ORG, OTHER_APP) as string).split(".");
    const tampered = `${Buffer.from(JSON.stringify({ purpose: "waiver_sign", orgId: ORG, applicationId: APP, exp })).toString("base64url")}.${signature}`;
    expect(verifyWaiverSigningToken(tampered, ORG, APP)).toBe(false);
    expect(
      verifyWaiverSigningToken(
        forge({ purpose: "waiver_sign", orgId: ORG, applicationId: APP, exp }, "other-secret"),
        ORG,
        APP,
      ),
    ).toBe(false);
    expect(
      verifyWaiverSigningToken(forge({ purpose: "shelter_join", orgId: ORG, applicationId: APP, exp }), ORG, APP),
    ).toBe(false);
    expect(verifyWaiverSigningToken("not-a-token", ORG, APP)).toBe(false);
    expect(verifyWaiverSigningToken("a.b.c", ORG, APP)).toBe(false);
  });

  it("fails closed without EMBED_SIGNING_SECRET and warns once", () => {
    const token = signWaiverSigningToken(ORG, APP) as string;
    vi.stubEnv("EMBED_SIGNING_SECRET", "");

    expect(signWaiverSigningToken(ORG, APP)).toBeNull();
    expect(verifyWaiverSigningToken(token, ORG, APP)).toBe(false);
    expect(log.warn).toHaveBeenCalledTimes(1);
    expect(log.warn.mock.calls[0]?.[0]).toMatchObject({ event: "embed_signing_secret_missing" });
  });
});
