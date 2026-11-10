import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createHmac } from "node:crypto";

// Set TOKEN_SECRET before importing the module
const TOKEN_SECRET = "test-secret-for-shelter-invite-tokens";
process.env.TOKEN_SECRET = TOKEN_SECRET;

vi.mock("@/lib/errors/logger", () => ({
  logError: vi.fn(),
  logInfo: vi.fn(),
  logWarning: vi.fn(),
}));

import { signShelterInviteToken, verifyShelterInviteToken } from "./shelter-invite";

const SHELTER_ID = "shelter-abc-123";
const REQUESTER_ID = "user-xyz-456";

describe("shelter invite token", () => {
  it("throws when TOKEN_SECRET is not set (line 15 true branch)", () => {
    const saved = process.env.TOKEN_SECRET;
    delete process.env.TOKEN_SECRET;
    try {
      expect(() => signShelterInviteToken(SHELTER_ID, REQUESTER_ID)).toThrow(
        "TOKEN_SECRET environment variable is not set",
      );
    } finally {
      process.env.TOKEN_SECRET = saved;
    }
  });

  it("round-trips a valid token (sign + verify returns correct shelterId and requesterId)", () => {
    const token = signShelterInviteToken(SHELTER_ID, REQUESTER_ID);
    const payload = verifyShelterInviteToken(token);

    expect(payload).not.toBeNull();
    expect(payload?.shelterId).toBe(SHELTER_ID);
    expect(payload?.requesterId).toBe(REQUESTER_ID);
  });

  it("returns null for a tampered token", () => {
    const token = signShelterInviteToken(SHELTER_ID, REQUESTER_ID);
    // Tamper: flip the first signature character to a guaranteed-different character.
    // Using a fixed 'X' has a 1/64 chance of matching the original (base64url alphabet),
    // which causes flaky failures since Date.now() changes the HMAC each run.
    const lastDot = token.lastIndexOf(".");
    const firstSigChar = token[lastDot + 1];
    const replacementChar = firstSigChar === "X" ? "Y" : "X";
    const tamperedToken = `${token.slice(0, lastDot + 1)}${replacementChar}${token.slice(lastDot + 2)}`;

    const payload = verifyShelterInviteToken(tamperedToken);
    expect(payload).toBeNull();
  });

  it("returns null for a token with no dot separator", () => {
    expect(verifyShelterInviteToken("nodot")).toBeNull();
  });

  it("returns null when signature length causes buffer size mismatch (short sig)", () => {
    // Produce a structurally valid b64.sig token but with a truncated signature (1 char)
    const token = signShelterInviteToken(SHELTER_ID, REQUESTER_ID);
    const lastDot = token.lastIndexOf(".");
    const truncatedToken = `${token.slice(0, lastDot + 1)}A`; // sig is 1 char
    expect(verifyShelterInviteToken(truncatedToken)).toBeNull();
  });

  it("returns null when payload fields have wrong types", () => {
    // Craft a token with a valid HMAC but an invalid payload shape
    const invalidPayload = { shelterId: 123, requesterId: null, expiresAt: "not-a-number" };
    const b64 = Buffer.from(JSON.stringify(invalidPayload)).toString("base64url");
    const sig = createHmac("sha256", TOKEN_SECRET).update(b64).digest("base64url");
    const token = `${b64}.${sig}`;
    expect(verifyShelterInviteToken(token)).toBeNull();
  });

  it("returns null and logs error when JSON.parse throws (malformed b64)", () => {
    // Forge a token with valid-looking hmac but b64 that decodes to invalid JSON
    const invalidB64 = Buffer.from("not-valid-json!!!").toString("base64url");
    const sig = createHmac("sha256", TOKEN_SECRET).update(invalidB64).digest("base64url");
    const token = `${invalidB64}.${sig}`;
    expect(verifyShelterInviteToken(token)).toBeNull();
  });

  describe("returns null for an expired token", () => {
    beforeEach(() => {
      vi.useFakeTimers();
    });

    afterEach(() => {
      vi.useRealTimers();
    });

    it("token is invalid after 8 days", () => {
      const token = signShelterInviteToken(SHELTER_ID, REQUESTER_ID);

      // Advance time by 8 days (past the 7-day TTL)
      vi.advanceTimersByTime(8 * 24 * 60 * 60 * 1000);

      const payload = verifyShelterInviteToken(token);
      expect(payload).toBeNull();
    });
  });
});
