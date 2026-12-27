// Google OAuth configuration

import type { GoogleOAuthState } from "./constants";
import { GOOGLE_AUTH_CALLBACK_PATH } from "./constants";
import { GoogleAuthError } from "./errors";
import { createHmac, timingSafeEqual } from "node:crypto";

export function getGoogleOAuthConfig() {
  const clientId = process.env.GOOGLE_CLIENT_ID;
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET;
  const appUrl = process.env.NEXT_PUBLIC_APP_URL;

  if (!clientId) throw new Error("GOOGLE_CLIENT_ID is required");
  if (!clientSecret) throw new Error("GOOGLE_CLIENT_SECRET is required");
  if (!appUrl) throw new Error("NEXT_PUBLIC_APP_URL is required");

  // Normalize trailing slashes — Google's OAuth validation requires an exact
  // string match against the registered redirect URI, so `app.com/` +
  // `/cb` → `app.com//cb` would silently break the OAuth flow.
  const normalizedAppUrl = appUrl.replace(/\/+$/, "");

  return {
    clientId,
    clientSecret,
    redirectUri: `${normalizedAppUrl}${GOOGLE_AUTH_CALLBACK_PATH}`,
  } as const;
}

// --- HMAC-signed OAuth state ---

function hmac(data: string, key: string): string {
  return createHmac("sha256", key).update(data).digest("base64url");
}

/** State HMAC key, kept separate from GOOGLE_CLIENT_SECRET (see apps/platform/src/lib/google-oauth-state.ts). */
function stateSecret(): string {
  const secret = process.env.GOOGLE_OAUTH_STATE_SECRET;
  if (!secret) throw new Error("GOOGLE_OAUTH_STATE_SECRET is required");
  return secret;
}

/** Sign an OAuth state payload so it can't be forged. */
export function signState(payload: GoogleOAuthState): string {
  const encoded = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const signature = hmac(encoded, stateSecret());
  return `${encoded}.${signature}`;
}

/** Verify and parse a signed OAuth state token. Returns null if invalid. */
export function verifyState(token: string): GoogleOAuthState | null {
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
    if (typeof parsed !== "object" || parsed === null || typeof parsed.userId !== "string") {
      return null;
    }

    const rawReturnUrl = typeof parsed.returnUrl === "string" ? parsed.returnUrl : "";
    const isSafeReturnUrl =
      rawReturnUrl.startsWith("/") && !rawReturnUrl.startsWith("//") && !rawReturnUrl.startsWith("/\\");

    return {
      userId: parsed.userId,
      returnUrl: isSafeReturnUrl ? rawReturnUrl : "/admin/settings/scheduling",
      requestedScopes: Array.isArray(parsed.requestedScopes) ? parsed.requestedScopes : [],
    };
  } catch {
    return null;
  }
}

// --- Auth URL ---

export function getGoogleAuthUrl(
  state: string,
  scopes: readonly string[],
  options?: { includeGrantedScopes?: boolean },
): string {
  const config = getGoogleOAuthConfig();
  const params = new URLSearchParams({
    client_id: config.clientId,
    redirect_uri: config.redirectUri,
    response_type: "code",
    scope: scopes.join(" "),
    access_type: "offline",
    prompt: "consent",
    state,
  });

  if (options?.includeGrantedScopes) {
    params.set("include_granted_scopes", "true");
  }

  return `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`;
}

// --- Token exchange ---

export interface GoogleTokens {
  access_token: string;
  refresh_token?: string;
  expires_in: number;
  token_type: string;
  scope?: string;
}

export async function exchangeCodeForTokens(code: string, redirectUri?: string): Promise<GoogleTokens> {
  const config = getGoogleOAuthConfig();
  const response = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      code,
      client_id: config.clientId,
      client_secret: config.clientSecret,
      redirect_uri: redirectUri ?? config.redirectUri,
      grant_type: "authorization_code",
    }),
  });

  if (!response.ok) {
    const error = await response.text();
    throw new GoogleAuthError(`Token exchange failed: ${error}`, "EXCHANGE_FAILED", error);
  }

  return response.json();
}

export async function refreshAccessToken(refreshToken: string, opts?: { signal?: AbortSignal }): Promise<GoogleTokens> {
  // A refresh grant needs only the client credentials — no redirect URI. Reading
  // the full OAuth config here would force API deployments to set
  // NEXT_PUBLIC_APP_URL just to run the scheduled refresh job.
  const clientId = process.env.GOOGLE_CLIENT_ID;
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET;
  if (!clientId) throw new Error("GOOGLE_CLIENT_ID is required");
  if (!clientSecret) throw new Error("GOOGLE_CLIENT_SECRET is required");
  const response = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      refresh_token: refreshToken,
      client_id: clientId,
      client_secret: clientSecret,
      grant_type: "refresh_token",
    }),
    signal: opts?.signal,
  });

  if (!response.ok) {
    const errorText = await response.text();
    const isInvalidGrant = errorText.includes("invalid_grant");
    throw new GoogleAuthError(
      `Token refresh failed: ${errorText}`,
      isInvalidGrant ? "INVALID_GRANT" : "REFRESH_FAILED",
      errorText,
    );
  }

  return response.json();
}
