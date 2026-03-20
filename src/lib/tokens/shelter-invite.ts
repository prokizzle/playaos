/**
 * HMAC-SHA256 signed tokens for shelter join-request confirmation emails.
 *
 * Token format (URL-safe base64):
 *   base64url(JSON.stringify({ shelterId, requesterId, exp })) + "." + base64url(hmac)
 *
 * The `exp` field is a Unix timestamp (seconds). Tokens expire after 7 days.
 * No DB lookup needed to validate — the signature covers the payload including expiry.
 */

import { createHmac, timingSafeEqual } from "node:crypto";

const TOKEN_TTL_SECONDS = 7 * 24 * 60 * 60; // 7 days

interface TokenPayload {
  shelterId: string;
  requesterId: string;
  orgId: string;
  exp: number;
}

function getSecret(): string {
  const secret = process.env.TOKEN_SECRET;
  if (!secret) throw new Error("TOKEN_SECRET env var is not set");
  return secret;
}

function b64urlEncode(s: string): string {
  return Buffer.from(s).toString("base64url");
}

function b64urlDecode(s: string): string {
  return Buffer.from(s, "base64url").toString("utf8");
}

export function signShelterInviteToken(shelterId: string, requesterId: string, orgId: string): string {
  const payload: TokenPayload = {
    shelterId,
    requesterId,
    orgId,
    exp: Math.floor(Date.now() / 1000) + TOKEN_TTL_SECONDS,
  };

  const payloadEncoded = b64urlEncode(JSON.stringify(payload));
  const mac = createHmac("sha256", getSecret()).update(payloadEncoded).digest("base64url");

  return `${payloadEncoded}.${mac}`;
}

export type VerifyResult =
  | { ok: true; shelterId: string; requesterId: string; orgId: string }
  | { ok: false; reason: "invalid" | "expired" };

export function verifyShelterInviteToken(token: string): VerifyResult {
  const dotIndex = token.lastIndexOf(".");
  if (dotIndex === -1) return { ok: false, reason: "invalid" };

  const payloadEncoded = token.slice(0, dotIndex);
  const mac = token.slice(dotIndex + 1);

  // Verify signature with timing-safe comparison
  const expectedMac = createHmac("sha256", getSecret()).update(payloadEncoded).digest("base64url");
  const macBuf = Buffer.from(mac, "base64url");
  const expectedBuf = Buffer.from(expectedMac, "base64url");

  if (macBuf.length !== expectedBuf.length || !timingSafeEqual(macBuf, expectedBuf)) {
    return { ok: false, reason: "invalid" };
  }

  let payload: TokenPayload;
  try {
    payload = JSON.parse(b64urlDecode(payloadEncoded)) as TokenPayload;
  } catch {
    // Token parse failure — expected for tampered/expired tokens, not an error to log
    return { ok: false, reason: "invalid" };
  }

  if (Math.floor(Date.now() / 1000) > payload.exp) {
    return { ok: false, reason: "expired" };
  }

  return { ok: true, shelterId: payload.shelterId, requesterId: payload.requesterId, orgId: payload.orgId };
}
