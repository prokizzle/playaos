import { z } from "zod";
import { getActiveClientCredentials } from "./oauth-client.server";

export interface SessionPayload {
  accessToken: string;
  refreshToken?: string;
  expiresAt: string;
}

export function oauthConfig() {
  const credentials = getActiveClientCredentials();
  if (!credentials.clientId || (credentials.mode === "confidential" && !credentials.clientSecret)) {
    throw new Error("PlayaOS OAuth client env not set");
  }
  const auth = new URL(process.env.NEXT_PUBLIC_PLAYAOS_AUTH_BASE_URL || "https://auth.playaos.app");
  const callback = new URL(process.env.PLAYAOS_OAUTH_REDIRECT_URI || "https://brcpickleballclub.com/auth/callback");
  for (const url of [auth, callback]) {
    if (
      url.username ||
      url.password ||
      (url.protocol !== "https:" && !(url.protocol === "http:" && url.hostname === "localhost"))
    ) {
      throw new Error("Invalid PlayaOS OAuth URL configuration");
    }
  }
  if (
    auth.pathname !== "/" ||
    auth.search ||
    auth.hash ||
    callback.pathname !== "/auth/callback" ||
    callback.search ||
    callback.hash
  ) {
    throw new Error("Invalid PlayaOS OAuth URL configuration");
  }
  return { ...credentials, authBase: auth.origin, redirectUri: callback.href, appOrigin: callback.origin };
}

export class OAuthError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
  ) {
    super(`PlayaOS OAuth ${status}: ${code}`);
  }
}

const responseSchema = z.object({
  access_token: z.string().min(1),
  refresh_token: z.string().min(1).optional(),
  expires_in: z
    .number()
    .finite()
    .positive()
    .max(86400 * 30),
});

async function tokenRequest(params: Record<string, string>): Promise<SessionPayload> {
  const config = oauthConfig();
  const body = new URLSearchParams({ ...params, client_id: config.clientId ?? "" });
  if (config.clientSecret) body.set("client_secret", config.clientSecret);
  const response = await fetch(`${config.authBase}/oauth/token`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
    body,
    cache: "no-store",
    signal: AbortSignal.timeout(10000),
  });
  const raw: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const error = z
      .object({ error: z.enum(["invalid_grant", "invalid_client", "invalid_request", "unauthorized_client"]) })
      .safeParse(raw);
    throw new OAuthError(response.status, error.success ? error.data.error : "token_request_failed");
  }
  const parsed = responseSchema.safeParse(raw);
  if (!parsed.success || (config.mode === "confidential" && !parsed.data.refresh_token)) {
    throw new OAuthError(response.status, "invalid_token_response");
  }
  return {
    accessToken: parsed.data.access_token,
    refreshToken: parsed.data.refresh_token,
    expiresAt: new Date(Date.now() + parsed.data.expires_in * 1000).toISOString(),
  };
}

export function exchangeCode(code: string, verifier: string): Promise<SessionPayload> {
  return tokenRequest({
    grant_type: "authorization_code",
    code,
    code_verifier: verifier,
    redirect_uri: oauthConfig().redirectUri,
  });
}

export function refreshTokens(refreshToken: string): Promise<SessionPayload> {
  return tokenRequest({ grant_type: "refresh_token", refresh_token: refreshToken });
}

export async function revokeSession(accessToken: string): Promise<boolean> {
  try {
    const response = await fetch(`${oauthConfig().authBase}/oauth/logout?scope=local`, {
      method: "POST",
      headers: { Authorization: `Bearer ${accessToken}` },
      cache: "no-store",
      signal: AbortSignal.timeout(10000),
    });
    return response.ok;
  } catch {
    return false;
  }
}
