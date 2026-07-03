let token: string | null = null;
let profileId: string | null = null;
let expiresAt: number | null = null; // ms epoch, from the JWT `exp` claim (PLA-806)

export function getAuthState(): { token: string | null; profileId: string | null; expiresAt: number | null } {
  return { token, profileId, expiresAt };
}

export function getToken(): string | null {
  return token;
}

/**
 * Store the embed JWT. `expiresAt` (ms) is decoded from the JWT `exp` claim — the signed claim is
 * authoritative — and the optional `nextExpiresAt` argument is used only as a fallback when the token
 * carries no decodable `exp` (PLA-806).
 */
export function setToken(nextToken: string, nextProfileId: string | null, nextExpiresAt?: number | null): void {
  token = nextToken;
  profileId = nextProfileId;
  expiresAt = decodeExpMs(nextToken) ?? nextExpiresAt ?? null;
}

export function clearAuth(): void {
  token = null;
  profileId = null;
  expiresAt = null;
}

/** True when a token exists and has passed, or is within `bufferSec` of, its expiry. */
export function isExpiring(bufferSec = 60): boolean {
  return token !== null && expiresAt !== null && Date.now() >= expiresAt - bufferSec * 1000;
}

/** True when a token exists and its expiry has passed. */
export function isExpired(): boolean {
  return token !== null && expiresAt !== null && Date.now() >= expiresAt;
}

/** Decode a JWT's `exp` claim (seconds) into ms, or null if the token is unreadable. */
function decodeExpMs(jwt: string): number | null {
  const payload = jwt.split(".")[1];
  if (!payload) return null;
  try {
    const json = JSON.parse(base64UrlDecode(payload)) as { exp?: unknown };
    return typeof json.exp === "number" ? json.exp * 1000 : null;
  } catch {
    return null;
  }
}

function base64UrlDecode(input: string): string {
  const b64 = input.replace(/-/g, "+").replace(/_/g, "/");
  const padded = b64.padEnd(Math.ceil(b64.length / 4) * 4, "=");
  return atob(padded);
}
