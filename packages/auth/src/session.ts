import { cognitoConfig } from "./cognito-config";
import { InvalidTokenError, SessionExpiredError } from "./errors";
import { type VerifiedCognitoToken, verifyCognitoToken } from "./jwt";
import { AUTH_COOKIES, type CognitoTokens } from "./types";

/**
 * Cookie options for auth tokens.
 * httpOnly + secure + SameSite=Lax for CSRF protection.
 */
const COOKIE_OPTIONS = {
  httpOnly: true,
  secure: process.env.NODE_ENV === "production",
  sameSite: "lax" as const,
  path: "/",
  // Access/ID tokens: short-lived (match Cognito token expiration, typically 1h)
  maxAge: 3600,
};

const REFRESH_COOKIE_OPTIONS = {
  ...COOKIE_OPTIONS,
  // Refresh token: long-lived (30 days, configurable in Cognito)
  maxAge: 30 * 24 * 3600,
};

/**
 * Minimal cookie interface compatible with Next.js cookies() API.
 * Allows this module to work without importing next/headers directly.
 */
export interface CookieStore {
  get(name: string): { value: string } | undefined;
  set(name: string, value: string, options?: Record<string, unknown>): void;
  delete(name: string): void;
}

/**
 * Get the current session by reading and validating the access token cookie.
 * Returns the verified token payload or null if no valid session exists.
 */
export async function getSession(cookies: CookieStore): Promise<VerifiedCognitoToken | null> {
  const accessTokenCookie = cookies.get(AUTH_COOKIES.ACCESS_TOKEN);
  if (!accessTokenCookie?.value) return null;

  try {
    return await verifyCognitoToken(accessTokenCookie.value);
  } catch (error) {
    if (error instanceof SessionExpiredError) {
      // Token expired — caller should attempt refresh
      return null;
    }
    if (error instanceof InvalidTokenError) {
      // Token invalid — clear cookies
      return null;
    }
    return null;
  }
}

/**
 * Get the raw access token from cookies without validation.
 * Useful for passing to API calls as a Bearer token.
 */
export function getAccessToken(cookies: CookieStore): string | null {
  return cookies.get(AUTH_COOKIES.ACCESS_TOKEN)?.value ?? null;
}

/**
 * Get the raw ID token from cookies without validation.
 */
export function getIdToken(cookies: CookieStore): string | null {
  return cookies.get(AUTH_COOKIES.ID_TOKEN)?.value ?? null;
}

/**
 * Store auth tokens in httpOnly cookies.
 */
export function setSession(cookies: CookieStore, tokens: CognitoTokens): void {
  cookies.set(AUTH_COOKIES.ACCESS_TOKEN, tokens.accessToken, COOKIE_OPTIONS);
  cookies.set(AUTH_COOKIES.ID_TOKEN, tokens.idToken, COOKIE_OPTIONS);
  cookies.set(AUTH_COOKIES.REFRESH_TOKEN, tokens.refreshToken, REFRESH_COOKIE_OPTIONS);
}

/**
 * Clear all auth cookies (sign out).
 */
export function clearSession(cookies: CookieStore): void {
  cookies.delete(AUTH_COOKIES.ACCESS_TOKEN);
  cookies.delete(AUTH_COOKIES.ID_TOKEN);
  cookies.delete(AUTH_COOKIES.REFRESH_TOKEN);
}

/**
 * Refresh the session using the refresh token.
 * Calls the Cognito token endpoint directly (no SDK dependency on the server).
 *
 * @returns New tokens if refresh succeeded, null if refresh token is invalid/expired.
 */
export async function refreshSession(cookies: CookieStore): Promise<CognitoTokens | null> {
  const refreshToken = cookies.get(AUTH_COOKIES.REFRESH_TOKEN)?.value;
  if (!refreshToken) return null;

  try {
    const tokenEndpoint = `https://cognito-idp.${cognitoConfig.region}.amazonaws.com/`;

    const response = await fetch(tokenEndpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/x-amz-json-1.1",
        "X-Amz-Target": "AWSCognitoIdentityProviderService.InitiateAuth",
      },
      body: JSON.stringify({
        AuthFlow: "REFRESH_TOKEN_AUTH",
        ClientId: cognitoConfig.clientId,
        AuthParameters: {
          REFRESH_TOKEN: refreshToken,
        },
      }),
    });

    if (!response.ok) return null;

    const data = await response.json();
    const result = data.AuthenticationResult;

    if (!result?.AccessToken || !result?.IdToken) return null;

    const tokens: CognitoTokens = {
      accessToken: result.AccessToken,
      idToken: result.IdToken,
      // Cognito does not return a new refresh token on refresh — reuse the existing one
      refreshToken,
    };

    // Update cookies with new tokens
    setSession(cookies, tokens);

    return tokens;
  } catch (_error) {
    return null;
  }
}
