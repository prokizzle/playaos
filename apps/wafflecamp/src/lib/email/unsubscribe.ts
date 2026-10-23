// src/lib/email/unsubscribe.ts
import { jwtVerify, SignJWT } from "jose";

import { getAppUrl } from "@/lib/app-url";
import { logError, logWarning } from "@/lib/errors/logger";

function getJwtSecret(): Uint8Array {
  const secret = process.env.SUPABASE_JWT_SECRET;
  if (!secret && process.env.NODE_ENV === "production") {
    throw new Error("SUPABASE_JWT_SECRET is required in production for unsubscribe token signing");
  }
  return new TextEncoder().encode(secret || "dev-secret-key");
}

/**
 * Generate a signed unsubscribe token for a user.
 * Token is valid for 30 days.
 */
export async function generateUnsubscribeToken(userId: string): Promise<string> {
  const token = await new SignJWT({ sub: userId, type: "unsubscribe" })
    .setProtectedHeader({ alg: "HS256" })
    .setExpirationTime("30d")
    .sign(getJwtSecret());

  return token;
}

/**
 * Verify an unsubscribe token and return the user ID.
 * Returns null if token is invalid, expired, or wrong type.
 */
export async function verifyUnsubscribeToken(token: string): Promise<string | null> {
  try {
    const { payload } = await jwtVerify(token, getJwtSecret());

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
 * Generate a full unsubscribe URL for use in email footers.
 */
export function generateUnsubscribeUrl(_userId: string, token: string): string {
  return `${getAppUrl()}/api/unsubscribe?token=${token}`;
}

/**
 * Enrich an EmailBaseContent object with a signed unsubscribe URL.
 * Returns the original object unchanged if userId is not provided or token generation fails.
 */
export async function withUnsubscribeUrl<T extends { unsubscribeUrl?: string }>(
  baseContent: T | null | undefined,
  userId?: string,
): Promise<T | null | undefined> {
  if (!baseContent || !userId) return baseContent;

  try {
    const token = await generateUnsubscribeToken(userId);
    return { ...baseContent, unsubscribeUrl: generateUnsubscribeUrl(userId, token) };
  } catch (error) {
    logError(error, {
      action: "withUnsubscribeUrl",
      extra: { userId },
    });
    return baseContent;
  }
}
