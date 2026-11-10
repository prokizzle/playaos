import { z } from "zod";

import { logger } from "./logger";
import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * Proof that an anonymous embed caller submitted an application (playa-0i3qp.11.74).
 *
 * The public application submit returns one of these beside the applicationId; the anonymous
 * waiver sign route accepts a signature only for the application the token names. Without it a
 * camp key plus a guessed or leaked applicationId was enough to sign for someone else.
 *
 * Format: `base64url(json payload).base64url(HMAC-SHA256)`, keyed by `EMBED_SIGNING_SECRET`.
 * The secret is dedicated so it rotates on its own and a leak only exposes this one token type;
 * `purpose` is signed too so the format can carry other embed tokens without them crossing over.
 * Fails closed: with no secret configured nothing is signed and nothing verifies.
 */

export const WAIVER_SIGNING_TOKEN_TTL_SECONDS = 24 * 60 * 60;
const PURPOSE = "waiver_sign";

const payloadSchema = z
  .object({
    purpose: z.literal(PURPOSE),
    // Compared for exact equality with the caller's ids below, so only the shape is checked here.
    orgId: z.string().min(1),
    applicationId: z.string().min(1),
    exp: z.number().int(),
  })
  .strict();

let warnedMissingSecret = false;

function signingSecret(): string | null {
  const value = process.env.EMBED_SIGNING_SECRET;
  if (value) return value;
  if (!warnedMissingSecret) {
    warnedMissingSecret = true;
    logger.warn({
      level: "warn",
      event: "embed_signing_secret_missing",
      message:
        "EMBED_SIGNING_SECRET is not set: application submits omit signingToken and anonymous waiver signing is refused",
    });
  }
  return null;
}

function mac(secret: string, encoded: string): Buffer {
  return createHmac("sha256", secret).update(encoded).digest();
}

const nowSeconds = () => Math.floor(Date.now() / 1000);

/** A signing token for this application, or null when no secret is configured. */
export function signWaiverSigningToken(orgId: string, applicationId: string): string | null {
  const secret = signingSecret();
  if (!secret) return null;
  const encoded = Buffer.from(
    JSON.stringify({ purpose: PURPOSE, orgId, applicationId, exp: nowSeconds() + WAIVER_SIGNING_TOKEN_TTL_SECONDS }),
  ).toString("base64url");
  return `${encoded}.${mac(secret, encoded).toString("base64url")}`;
}

/**
 * True only for an unexpired token, signed with the current secret, that names exactly this org and
 * application. Any malformed, foreign, expired or unverifiable token is false.
 */
export function verifyWaiverSigningToken(token: string, orgId: string, applicationId: string): boolean {
  const secret = signingSecret();
  if (!secret) return false;
  const [encoded, signature, extra] = token.split(".");
  if (!encoded || !signature || extra !== undefined) return false;
  const expected = mac(secret, encoded);
  const supplied = Buffer.from(signature, "base64url");
  if (supplied.length !== expected.length || !timingSafeEqual(supplied, expected)) return false;
  try {
    const parsed = payloadSchema.safeParse(JSON.parse(Buffer.from(encoded, "base64url").toString()));
    return (
      parsed.success &&
      parsed.data.orgId === orgId &&
      parsed.data.applicationId === applicationId &&
      parsed.data.exp > nowSeconds()
    );
  } catch {
    return false;
  }
}

/** Test seam: forget that the missing-secret warning was logged. */
export function resetWaiverSigningTokenWarningForTests(): void {
  warnedMissingSecret = false;
}
