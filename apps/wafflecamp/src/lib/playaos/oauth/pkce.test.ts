// @vitest-environment node

import { describe, expect, it } from "vitest";

import { codeChallengeS256, createCodeVerifier, createState, safeEqual } from "./pkce";
import { createHash } from "node:crypto";

describe("pkce", () => {
  it("generates 32-byte base64url state and verifier values", () => {
    const state = createState();
    const verifier = createCodeVerifier();

    expect(state).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(verifier).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(createState()).not.toBe(state);
  });

  it("derives the RFC 7636 appendix B challenge", () => {
    expect(codeChallengeS256("dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk")).toBe(
      "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM",
    );
  });

  it("matches a plain SHA-256 digest", () => {
    const verifier = createCodeVerifier();
    expect(codeChallengeS256(verifier)).toBe(createHash("sha256").update(verifier).digest("base64url"));
  });

  it("compares strings exactly", () => {
    expect(safeEqual("abc", "abc")).toBe(true);
    expect(safeEqual("abc", "abd")).toBe(false);
    expect(safeEqual("abc", "abcd")).toBe(false);
  });
});
