import { timingSafeEqual } from "node:crypto";

function base64url(bytes: ArrayBuffer | Uint8Array): string {
  return Buffer.from(bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes)).toString("base64url");
}

export async function verifyPkceChallenge(verifier: string, challenge: string): Promise<boolean> {
  const hashBuf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier));
  const hash = Buffer.from(hashBuf);

  // `Buffer.from(s, "base64url")` per Node docs silently drops invalid
  // characters rather than throwing, so the length check below is the
  // only real malformed-input guard.
  const candidate = Buffer.from(challenge, "base64url");
  if (candidate.length !== hash.length) return false;

  return timingSafeEqual(hash, candidate);
}

export async function createChallenge(): Promise<{ verifier: string; challenge: string }> {
  const random = crypto.getRandomValues(new Uint8Array(32));
  const verifier = base64url(random);
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier));
  return { verifier, challenge: base64url(hash) };
}
