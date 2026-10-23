import { z } from "zod";

import { getPlayaosOAuthConfig } from "../env";
import type { PlayaosSession } from "./session-cookie";

/**
 * PlayaOS's OAuth token endpoint, `{NEXT_PUBLIC_PLAYAOS_AUTH_BASE_URL}/oauth/token`
 * (ADR-102). waffles-admin is a confidential client, so every call carries
 * the client secret in the form body (`client_secret_post`).
 */

const REQUEST_TIMEOUT_MS = 10_000;

const tokenResponseSchema = z.object({
  access_token: z.string().min(1),
  refresh_token: z.string().min(1),
  expires_in: z.number().positive(),
});

export class TokenEndpointError extends Error {
  constructor(
    readonly status: number,
    readonly code: string | null,
  ) {
    super(`PlayaOS token endpoint returned ${status}${code ? ` (${code})` : ""}`);
    this.name = "TokenEndpointError";
  }
}

async function postToken(params: Record<string, string>): Promise<PlayaosSession> {
  const { authUrl, clientId, clientSecret } = getPlayaosOAuthConfig();
  const response = await fetch(`${authUrl}/oauth/token`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
    body: new URLSearchParams({ ...params, client_id: clientId, client_secret: clientSecret }),
    cache: "no-store",
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  const body: unknown = await response.json().catch(() => null);

  if (!response.ok) {
    const code = (body as { error?: unknown } | null)?.error;
    throw new TokenEndpointError(response.status, typeof code === "string" ? code : null);
  }
  const parsed = tokenResponseSchema.safeParse(body);
  if (!parsed.success) {
    throw new TokenEndpointError(response.status, "invalid_token_response");
  }
  return {
    accessToken: parsed.data.access_token,
    refreshToken: parsed.data.refresh_token,
    expiresAt: Math.floor(Date.now() / 1000) + parsed.data.expires_in,
  };
}

/** Authorization-code grant, with the same `redirect_uri` the authorize request sent. */
export function exchangeCode(code: string, codeVerifier: string): Promise<PlayaosSession> {
  return postToken({
    grant_type: "authorization_code",
    code,
    redirect_uri: getPlayaosOAuthConfig().redirectUri,
    code_verifier: codeVerifier,
  });
}

/** Refresh-token grant. The returned session carries the rotated refresh token. */
export function refresh(refreshToken: string): Promise<PlayaosSession> {
  return postToken({ grant_type: "refresh_token", refresh_token: refreshToken });
}

/**
 * End this session and its refresh token at PlayaOS (`/logout?scope=local`).
 * Best effort: logout clears the waffles cookie whatever this returns.
 */
export async function revokeSession(accessToken: string): Promise<boolean> {
  const { authUrl } = getPlayaosOAuthConfig();
  try {
    const response = await fetch(`${authUrl}/oauth/logout?scope=local`, {
      method: "POST",
      headers: { Authorization: `Bearer ${accessToken}` },
      cache: "no-store",
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    return response.ok;
  } catch {
    return false;
  }
}
