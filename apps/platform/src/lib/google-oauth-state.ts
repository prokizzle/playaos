import { createHmac, timingSafeEqual } from "node:crypto";

export interface OrgGoogleOAuthState {
  orgId: string;
  connectedByUserId: string;
}

/** Internal signed payload: the public state plus an issued-at for freshness. */
interface SignedOrgGoogleOAuthState extends OrgGoogleOAuthState {
  iat: number;
}

/** Reject signed state older than this to limit replay (PLA-663 review). */
const STATE_MAX_AGE_MS = 10 * 60 * 1000;

/**
 * HMAC key for the state token. Deliberately not GOOGLE_CLIENT_SECRET: the OAuth client secret is sent to
 * Google on every token exchange, so reusing it as a signing key ties state forgery to any leak of that
 * credential, and rotating one would silently rotate the other.
 */
function stateSecret(): string {
  const secret = process.env.GOOGLE_OAUTH_STATE_SECRET;
  if (!secret) throw new Error("GOOGLE_OAUTH_STATE_SECRET is required");
  return secret;
}

function hmac(data: string, key: string): string {
  return createHmac("sha256", key).update(data).digest("base64url");
}

/** Sign an org-scoped Google OAuth state payload so it can't be forged. */
export function signOrgGoogleState(payload: OrgGoogleOAuthState): string {
  const signed: SignedOrgGoogleOAuthState = { ...payload, iat: Date.now() };
  const encoded = Buffer.from(JSON.stringify(signed)).toString("base64url");
  const signature = hmac(encoded, stateSecret());
  return `${encoded}.${signature}`;
}

/** Verify + parse a signed org Google OAuth state token. Null if invalid. */
export function verifyOrgGoogleState(token: string): OrgGoogleOAuthState | null {
  try {
    const dotIndex = token.indexOf(".");
    if (dotIndex === -1) return null;

    const encoded = token.slice(0, dotIndex);
    const signature = token.slice(dotIndex + 1);
    const expected = hmac(encoded, stateSecret());

    const sigBuf = Buffer.from(signature);
    const expBuf = Buffer.from(expected);
    if (sigBuf.length !== expBuf.length || !timingSafeEqual(sigBuf, expBuf)) return null;

    const parsed = JSON.parse(Buffer.from(encoded, "base64url").toString());
    if (
      typeof parsed !== "object" ||
      parsed === null ||
      typeof parsed.orgId !== "string" ||
      typeof parsed.connectedByUserId !== "string" ||
      typeof parsed.iat !== "number"
    ) {
      return null;
    }
    if (Date.now() - parsed.iat > STATE_MAX_AGE_MS) return null;
    return { orgId: parsed.orgId, connectedByUserId: parsed.connectedByUserId };
  } catch {
    return null;
  }
}
