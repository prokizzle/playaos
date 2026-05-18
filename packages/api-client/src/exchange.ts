/**
 * Server-side OAuth-code → ID-token exchange (PLA-573 T24).
 *
 * Used by camp sites' confidential-client backends to swap a one-time
 * authorization code from the PlayaOS IdP for a short-lived ID token.
 * Public/PKCE-only clients exchange directly from the browser via
 * `usePlayaOSAuth` in `@playaos/react`; this helper exists for confidential
 * clients that need to send the client_secret server-side.
 */

export interface ExchangeParams {
  authBaseUrl?: string;
  code: string;
  codeVerifier: string;
  clientId: string;
  clientSecret: string;
  redirectUri: string;
}

export interface ExchangeResult {
  idToken: string;
  expiresAt: string;
  refreshToken: string;
}

export async function exchangeCode(params: ExchangeParams): Promise<ExchangeResult> {
  const base = params.authBaseUrl ?? "https://auth.playaos.app";
  const res = await fetch(`${base}/api/auth/v1/exchange`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      code: params.code,
      code_verifier: params.codeVerifier,
      client_id: params.clientId,
      client_secret: params.clientSecret,
      redirect_uri: params.redirectUri,
    }),
  });
  let body: unknown;
  try {
    body = await res.json();
  } catch {
    throw new Error(`Exchange failed: non-JSON response (${res.status})`);
  }

  if (!res.ok) {
    const errorReason =
      typeof body === "object" && body !== null && "error" in body && typeof body.error === "string"
        ? body.error
        : String(res.status);
    throw new Error(`Exchange failed: ${errorReason}`);
  }

  if (
    typeof body !== "object" ||
    body === null ||
    !("idToken" in body) ||
    typeof body.idToken !== "string" ||
    !("expiresAt" in body) ||
    typeof body.expiresAt !== "string"
  ) {
    throw new Error("Exchange failed: malformed success response");
  }

  // refreshToken is optional in the response (public clients don't get one);
  // surface as undefined when absent. Result type's refreshToken is required
  // because exchangeCode is the confidential-client helper — keep it required
  // in the typed return but pull it defensively in case the server omits it.
  const refreshToken = "refreshToken" in body && typeof body.refreshToken === "string" ? body.refreshToken : undefined;

  if (refreshToken === undefined) {
    throw new Error("Exchange failed: missing refreshToken in confidential response");
  }

  return {
    idToken: body.idToken,
    expiresAt: body.expiresAt,
    refreshToken,
  };
}
