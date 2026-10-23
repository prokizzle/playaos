/**
 * PlayaOS backend env. **Server-only**: the org API key must never reach the
 * browser bundle, so these are deliberately not `NEXT_PUBLIC_*` (ADR-086).
 */

function assertServer(): void {
  if (typeof window !== "undefined") {
    throw new Error("PlayaOS backend credentials are server-only and must not be read in the browser");
  }
}

/** Base URL for authenticated `/api/v1` routes. */
export function getPlayaosApiUrl(): string {
  return process.env.PLAYAOS_API_BASE_URL ?? "https://api.playaos.app";
}

/** Org API key (`pk_live_*`). Server-only. */
export function getPlayaosApiKey(): string {
  assertServer();
  const key = process.env.PLAYAOS_API_KEY;
  if (!key) {
    throw new Error("PLAYAOS_API_KEY is not set");
  }
  return key;
}

function requireServerEnv(name: string): string {
  assertServer();
  const value = process.env[name];
  if (!value) {
    throw new Error(`${name} is not set`);
  }
  return value;
}

/**
 * Confidential OAuth client for PlayaOS sign-in (ADR-102). Server-only, and
 * read only on `PLAYAOS_BACKEND=playaos` paths, so legacy deploys need none of it.
 */
export interface PlayaosOAuthConfig {
  /** PlayaOS auth origin (`https://auth.playaos.app`), serving `/oauth/{authorize,token,logout}` (ADR-102 amendment). */
  authUrl: string;
  clientId: string;
  clientSecret: string;
  /** Registered exactly with the client; its origin is also the app origin for redirects. */
  redirectUri: string;
}

export function getPlayaosOAuthConfig(): PlayaosOAuthConfig {
  return {
    authUrl: requireServerEnv("NEXT_PUBLIC_PLAYAOS_AUTH_BASE_URL").replace(/\/$/, ""),
    clientId: requireServerEnv("NEXT_PUBLIC_PLAYAOS_CONFIDENTIAL_CLIENT_ID"),
    clientSecret: requireServerEnv("PLAYAOS_CLIENT_SECRET"),
    redirectUri: requireServerEnv("PLAYAOS_OAUTH_REDIRECT_URI"),
  };
}

/** Key material for the sealed session and transaction cookies. At least 32 characters. */
export function getPlayaosSessionSecret(): string {
  const secret = requireServerEnv("PLAYAOS_SESSION_SECRET");
  if (secret.length < 32) {
    throw new Error("PLAYAOS_SESSION_SECRET must be at least 32 characters");
  }
  return secret;
}

const ORG_SLUG = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;

/**
 * Absolute URL of `path` on the camp's PlayaOS portal (`https://{slug}.playaos.app`),
 * for features waffles-admin links out to under `PLAYAOS_BACKEND=playaos` (ADR-103).
 * `NEXT_PUBLIC_PLAYAOS_ORG_SLUG` is a public value, so this is safe in the browser.
 */
export function getPlayaosPortalUrl(path = "/"): string {
  const slug = process.env.NEXT_PUBLIC_PLAYAOS_ORG_SLUG?.trim();
  if (!slug) {
    throw new Error("NEXT_PUBLIC_PLAYAOS_ORG_SLUG is not set");
  }
  if (!ORG_SLUG.test(slug)) {
    throw new Error(`NEXT_PUBLIC_PLAYAOS_ORG_SLUG is not a valid subdomain: ${slug}`);
  }
  if (!path.startsWith("/") || path.startsWith("//")) {
    throw new Error(`PlayaOS portal path must be absolute and same-origin: ${path}`);
  }
  return `https://${slug}.playaos.app${path}`;
}
