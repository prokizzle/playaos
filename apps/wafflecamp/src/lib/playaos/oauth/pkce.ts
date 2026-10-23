import { createHash, randomBytes, timingSafeEqual } from "node:crypto";

/** 32 random bytes, base64url: the OAuth `state` value (ADR-102 step 2). */
export function createState(): string {
  return randomBytes(32).toString("base64url");
}

/** PKCE `code_verifier`: 32 random bytes encode to 43 characters, the RFC 7636 minimum. */
export function createCodeVerifier(): string {
  return randomBytes(32).toString("base64url");
}

/** S256 `code_challenge` = BASE64URL(SHA256(verifier)). */
export function codeChallengeS256(verifier: string): string {
  return createHash("sha256").update(verifier).digest("base64url");
}

/** Constant-time string equality, so the callback's `state` check leaks nothing through timing. */
export function safeEqual(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}
