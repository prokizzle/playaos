import { describe, expect, it, vi } from "vitest";

import { createHmac } from "node:crypto";

vi.stubEnv("TOKEN_SECRET", "test-secret-for-unit-tests-only");

import { signShelterInviteToken, verifyShelterInviteToken } from "./shelter-invite";

const SHELTER_ID = "shelter-abc-123";
const REQUESTER_ID = "user-xyz-456";
const ORG_ID = "org-test-789";

describe("shelter invite tokens", () => {
  it("signs and verifies a valid token including orgId", () => {
    const token = signShelterInviteToken(SHELTER_ID, REQUESTER_ID, ORG_ID);
    const result = verifyShelterInviteToken(token);

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.shelterId).toBe(SHELTER_ID);
    expect(result.requesterId).toBe(REQUESTER_ID);
    expect(result.orgId).toBe(ORG_ID);
  });

  it("rejects a tampered token", () => {
    const token = signShelterInviteToken(SHELTER_ID, REQUESTER_ID, ORG_ID);
    const tampered = `${token.slice(0, -4)}XXXX`;
    expect(verifyShelterInviteToken(tampered)).toEqual({ ok: false, reason: "invalid" });
  });

  it("rejects a token with no dot separator", () => {
    expect(verifyShelterInviteToken("nodot")).toEqual({ ok: false, reason: "invalid" });
  });

  it("rejects an expired token", () => {
    // Mock time to be 8 days in the future
    const realNow = Date.now;
    Date.now = () => realNow() + 8 * 24 * 60 * 60 * 1000;

    const token = signShelterInviteToken(SHELTER_ID, REQUESTER_ID, ORG_ID);

    Date.now = realNow;

    // Resign with past exp by manually building
    const parts = token.split(".");
    const payload = JSON.parse(Buffer.from(parts[0], "base64url").toString());
    payload.exp = Math.floor(Date.now() / 1000) - 1; // already expired
    const expiredPayload = Buffer.from(JSON.stringify(payload)).toString("base64url");

    const newMac = createHmac("sha256", "test-secret-for-unit-tests-only").update(expiredPayload).digest("base64url");
    const expiredToken = `${expiredPayload}.${newMac}`;

    expect(verifyShelterInviteToken(expiredToken)).toEqual({ ok: false, reason: "expired" });
  });

  it("rejects a token with an invalid JSON payload", () => {
    const badPayload = Buffer.from("not-json").toString("base64url");

    const mac = createHmac("sha256", "test-secret-for-unit-tests-only").update(badPayload).digest("base64url");
    expect(verifyShelterInviteToken(`${badPayload}.${mac}`)).toEqual({ ok: false, reason: "invalid" });
  });
});
