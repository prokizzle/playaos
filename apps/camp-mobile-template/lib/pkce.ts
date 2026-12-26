// PKCE (RFC 7636) helpers. The random source and SHA-256 are injected so this stays pure: the app
// passes expo-crypto, tests pass fakes.

/** Base64 (standard alphabet, padded or not) to base64url without padding. */
export function toBase64Url(base64: string): string {
  return base64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** Lowercase hex of `bytes`: a URL-safe random string of 2 × length characters. */
export function toHex(bytes: Uint8Array): string {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

export interface PkceCrypto {
  randomBytes(length: number): Promise<Uint8Array>;
  /** SHA-256 of a UTF-8 string, base64 encoded. */
  sha256Base64(input: string): Promise<string>;
}

export interface PkcePair {
  state: string;
  verifier: string;
  challenge: string;
}

/** A fresh state, verifier (64 hex chars, inside RFC 7636's 43–128) and S256 challenge. */
export async function createPkcePair(crypto: PkceCrypto): Promise<PkcePair> {
  const state = toHex(await crypto.randomBytes(32));
  const verifier = toHex(await crypto.randomBytes(32));
  const challenge = toBase64Url(await crypto.sha256Base64(verifier));
  return { state, verifier, challenge };
}

export function authorizeUrl(options: {
  authUrl: string;
  clientId: string;
  redirectUri: string;
  pkce: PkcePair;
}): string {
  const url = new URL('/oauth/authorize', options.authUrl);
  url.search = new URLSearchParams({
    client_id: options.clientId,
    redirect_uri: options.redirectUri,
    response_type: 'code',
    scope: 'openid profile email',
    state: options.pkce.state,
    code_challenge: options.pkce.challenge,
    code_challenge_method: 'S256',
  }).toString();
  return url.toString();
}

/**
 * The authorization code from the OAuth redirect, or null when the redirect is not ours, carries an
 * error, or its state does not match (a forged or replayed callback).
 */
export function readCallback(callback: string, redirectUri: string, state: string): string | null {
  let url: URL;
  let expected: URL;
  try {
    url = new URL(callback);
    expected = new URL(redirectUri);
  } catch {
    return null;
  }
  const params = url.searchParams;
  const ours =
    url.protocol === expected.protocol &&
    url.host === expected.host &&
    url.pathname === expected.pathname;
  if (!ours || params.has('error')) return null;
  if (params.getAll('state').length !== 1 || params.get('state') !== state) return null;
  const codes = params.getAll('code');
  return codes.length === 1 && codes[0] ? codes[0] : null;
}
