// @vitest-environment node

import { describe, expect, it } from "vitest";

import { createChallenge, verifyPkceChallenge } from "./pkce";

describe("PKCE S256", () => {
  it("verifies a valid (verifier, challenge) pair (RFC 7636 example)", async () => {
    const verifier = "dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk";
    const challenge = "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM";
    expect(await verifyPkceChallenge(verifier, challenge)).toBe(true);
  });

  it("rejects a wrong verifier", async () => {
    expect(await verifyPkceChallenge("not-the-verifier", "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM")).toBe(false);
  });

  it("createChallenge round-trips with verifyPkceChallenge", async () => {
    const { verifier, challenge } = await createChallenge();
    expect(await verifyPkceChallenge(verifier, challenge)).toBe(true);
  });

  it("createChallenge produces 32-byte verifier (base64url ~= 43 chars)", async () => {
    const { verifier } = await createChallenge();
    expect(verifier.length).toBeGreaterThanOrEqual(43);
    expect(verifier.length).toBeLessThanOrEqual(44);
  });
});
