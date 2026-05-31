/**
 * Server-side OAuth-code → ID-token exchange.
 *
 * Swaps a one-time authorization code from the PlayaOS IdP for a short-lived
 * ID token. Confidential clients pass `clientSecret`, which is sent to the
 * token endpoint server-side. Public/PKCE-only clients omit it — the
 * authorization-code + code_verifier pair is the sole credential. Public
 * clients can also exchange directly from the browser via `usePlayaOSAuth`
 * in `@playaos/react`.
 */

export interface ExchangeParams {
  authBaseUrl?: string;
  code: string;
  codeVerifier: string;
  clientId: string;
  /** Confidential clients only. Omit for public/PKCE-only clients. */
  clientSecret?: string;
  redirectUri: string;
}

export interface ExchangeResult {
  idToken: string;
  expiresAt: string;
  /** Confidential clients only. Undefined for public clients. */
  refreshToken?: string;
}

export async function exchangeCode(params: ExchangeParams): Promise<ExchangeResult> {
  const base = params.authBaseUrl ?? "https://auth.playaos.app";
  // A confidential client is identified by passing clientSecret at all — even an
  // empty string. We forward it as-is so the server validates it (an empty or
  // wrong secret is rejected there); public clients omit the field entirely.
  const isConfidential = params.clientSecret !== undefined;
  const res = await fetch(`${base}/api/auth/v1/exchange`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      code: params.code,
      code_verifier: params.codeVerifier,
      client_id: params.clientId,
      ...(isConfidential ? { client_secret: params.clientSecret } : {}),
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

  // The server mints a refresh token only for confidential clients (it sets
  // `withRefreshToken: client.type === "confidential"`); public clients get
  // none. Surface it when present, otherwise leave it undefined.
  const refreshToken = "refreshToken" in body && typeof body.refreshToken === "string" ? body.refreshToken : undefined;

  // A confidential client that gets no refresh token means the server response
  // is malformed or the rotation flow is broken — surface it rather than
  // silently returning a result the caller can't refresh.
  if (isConfidential && refreshToken === undefined) {
    throw new Error("Exchange failed: confidential client response missing refreshToken");
  }

  return {
    idToken: body.idToken,
    expiresAt: body.expiresAt,
    ...(refreshToken !== undefined ? { refreshToken } : {}),
  };
}
