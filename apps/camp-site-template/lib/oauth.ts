// Member sign-in against the PlayaOS authorization server: authorization code + PKCE, refresh and
// logout. The authorization server issues the access token the API verifies (ADR-086/121); this site
// never decodes it to decide who someone is.
import { z } from "zod";

import type { AuthConfig } from "./config";

export interface TokenSet {
  accessToken: string;
  refreshToken?: string;
  /** ISO timestamp. */
  expiresAt: string;
}

export class OAuthError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
  ) {
    super(`PlayaOS OAuth ${status}: ${code}`);
    this.name = "OAuthError";
  }
}

const TIMEOUT_MS = 10_000;
const MAX_TOKEN_LIFETIME_SECONDS = 30 * 86_400;
const tokenResponse = z.object({
  access_token: z.string().min(1),
  refresh_token: z.string().min(1).optional(),
  expires_in: z.number().finite().positive().max(MAX_TOKEN_LIFETIME_SECONDS),
});
const errorResponse = z.object({ error: z.string().min(1).max(64) });

export function authorizeUrl(config: AuthConfig, params: { state: string; codeChallenge: string }): URL {
  const url = new URL(`${config.authUrl}/oauth/authorize`);
  url.search = new URLSearchParams({
    response_type: "code",
    client_id: config.clientId,
    redirect_uri: config.redirectUri,
    scope: "openid profile email",
    code_challenge: params.codeChallenge,
    code_challenge_method: "S256",
    state: params.state,
  }).toString();
  return url;
}

async function tokenRequest(config: AuthConfig, params: Record<string, string>, now: number): Promise<TokenSet> {
  const body = new URLSearchParams({ ...params, client_id: config.clientId });
  if (config.clientSecret) body.set("client_secret", config.clientSecret);
  const response = await fetch(`${config.authUrl}/oauth/token`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
    body,
    cache: "no-store",
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  const raw: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const parsed = errorResponse.safeParse(raw);
    throw new OAuthError(response.status, parsed.success ? parsed.data.error : "token_request_failed");
  }
  const parsed = tokenResponse.safeParse(raw);
  if (!parsed.success) throw new OAuthError(response.status, "invalid_token_response");
  return {
    accessToken: parsed.data.access_token,
    ...(parsed.data.refresh_token ? { refreshToken: parsed.data.refresh_token } : {}),
    expiresAt: new Date(now + parsed.data.expires_in * 1000).toISOString(),
  };
}

export function exchangeCode(config: AuthConfig, code: string, codeVerifier: string, now = Date.now()) {
  return tokenRequest(
    config,
    { grant_type: "authorization_code", code, code_verifier: codeVerifier, redirect_uri: config.redirectUri },
    now,
  );
}

export function refreshTokens(config: AuthConfig, refreshToken: string, now = Date.now()) {
  return tokenRequest(config, { grant_type: "refresh_token", refresh_token: refreshToken }, now);
}

/** Ends the session at the authorization server. Best effort: the local cookie is cleared either way. */
export async function revokeSession(config: AuthConfig, accessToken: string): Promise<boolean> {
  try {
    const response = await fetch(`${config.authUrl}/oauth/logout?scope=local`, {
      method: "POST",
      headers: { Authorization: `Bearer ${accessToken}` },
      cache: "no-store",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    return response.ok;
  } catch {
    return false;
  }
}

/** True when the token set expires within `marginMs` (or its expiry is unreadable). */
export function expiresWithin(tokens: TokenSet, marginMs: number, now = Date.now()): boolean {
  const expiry = Date.parse(tokens.expiresAt);
  return !Number.isFinite(expiry) || expiry <= now + marginMs;
}
