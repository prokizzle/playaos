// src/lib/email/unsubscribe.ts

import { logWarning } from "@playa-os/portal-infra/errors/logger";
import { jwtVerify, SignJWT } from "jose";

function getJwtSecret() {
  if (process.env.UNSUBSCRIBE_JWT_SECRET) return process.env.UNSUBSCRIBE_JWT_SECRET;

  if (process.env.NODE_ENV === "production") {
    throw new Error("UNSUBSCRIBE_JWT_SECRET is required in production");
  }

  logWarning("UNSUBSCRIBE_JWT_SECRET not set — using dev-secret-key for unsubscribe tokens", {
    action: "unsubscribe.init",
  });
  return "dev-secret-key";
}

const JWT_SECRET = new TextEncoder().encode(getJwtSecret());

/**
 * Generate a signed unsubscribe token for a user.
 * Token is valid for 30 days.
 */
export async function generateUnsubscribeToken(userId: string): Promise<string> {
  const token = await new SignJWT({ sub: userId, type: "unsubscribe" })
    .setProtectedHeader({ alg: "HS256" })
    .setExpirationTime("30d")
    .sign(JWT_SECRET);

  return token;
}

/**
 * Verify an unsubscribe token and return the user ID.
 * Returns null if token is invalid, expired, or wrong type.
 */
export async function verifyUnsubscribeToken(token: string): Promise<string | null> {
  try {
    const { payload } = await jwtVerify(token, JWT_SECRET);

    if (payload.type !== "unsubscribe" || typeof payload.sub !== "string") {
      return null;
    }

    return payload.sub;
  } catch (error) {
    logWarning("Failed to verify unsubscribe token", { action: "verifyUnsubscribeToken", extra: { error } });
    return null;
  }
}

/**
 * Generate a full unsubscribe URL for use in email footers. `origin` is the camp's
 * canonical origin (`orgOrigin(slug)`), captured at the call site — emails are sent
 * outside a request context, so the link must not come from build-time `getAppUrl()`
 * (which falls back to the internal `VERCEL_URL`, PLA-825).
 */
export function generateUnsubscribeUrl(_userId: string, token: string, origin: string): string {
  return `${origin}/api/unsubscribe?token=${token}`;
}
