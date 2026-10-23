import { logError } from "@/lib/errors/logger";

import { createHmac, timingSafeEqual } from "node:crypto";

const TOKEN_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days

interface ShelterInvitePayload {
  shelterId: string;
  requesterId: string;
  expiresAt: number;
}

function getSecret(): string {
  const secret = process.env.TOKEN_SECRET;
  if (!secret) throw new Error("TOKEN_SECRET environment variable is not set");
  return secret;
}

export function signShelterInviteToken(shelterId: string, requesterId: string): string {
  const payload: ShelterInvitePayload = {
    shelterId,
    requesterId,
    expiresAt: Date.now() + TOKEN_TTL_MS,
  };
  const b64 = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const sig = createHmac("sha256", getSecret()).update(b64).digest("base64url");
  return `${b64}.${sig}`;
}

export function verifyShelterInviteToken(token: string): ShelterInvitePayload | null {
  try {
    const dot = token.lastIndexOf(".");
    if (dot === -1) return null;
    const b64 = token.slice(0, dot);
    const sig = token.slice(dot + 1);
    const expectedSig = createHmac("sha256", getSecret()).update(b64).digest("base64url");

    let sigMatch = false;
    try {
      sigMatch = timingSafeEqual(Buffer.from(sig, "base64url"), Buffer.from(expectedSig, "base64url"));
    } catch {
      // Buffer size mismatch — malformed signature
      return null;
    }
    if (!sigMatch) return null;

    const raw = JSON.parse(Buffer.from(b64, "base64url").toString()) as unknown;
    if (
      typeof (raw as Record<string, unknown>).shelterId !== "string" ||
      typeof (raw as Record<string, unknown>).requesterId !== "string" ||
      typeof (raw as Record<string, unknown>).expiresAt !== "number"
    ) {
      return null;
    }
    const payload = raw as ShelterInvitePayload;
    if (payload.expiresAt < Date.now()) return null;
    return payload;
  } catch (err) {
    logError(err, { action: "verifyShelterInviteToken" });
    return null;
  }
}
