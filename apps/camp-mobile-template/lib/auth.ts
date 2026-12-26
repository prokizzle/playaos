// Member sign-in as a public OAuth client with PKCE: no client secret, no org API key. Tokens live
// in the secure store. Every native dependency is injected (lib/native.ts wires the real ones), so
// the flow is unit tested without a device.
import { authorizeUrl, createPkcePair, type PkceCrypto, readCallback } from './pkce';
import type { KeyValueStore } from './token-store';

export interface Tokens {
  accessToken: string;
  refreshToken: string;
  /** Epoch milliseconds. */
  expiresAt: number;
}

export type AuthSessionResult = { type: 'success'; url: string } | { type: string };

/** The one fetch signature these clients use; narrower than the overloaded global. */
export type FetchLike = (url: string, init?: RequestInit) => Promise<Response>;

export interface AuthDeps {
  store: KeyValueStore;
  crypto: PkceCrypto;
  /** expo-web-browser's openAuthSessionAsync. */
  openAuthSession(url: string, redirectUri: string): Promise<AuthSessionResult>;
  fetch: FetchLike;
  now?: () => number;
}

export interface AuthSettings {
  authUrl: string;
  clientId: string;
  redirectUri: string;
}

/** Refresh this long before the access token expires, so a request never carries a dead token. */
export const REFRESH_LEEWAY_MS = 60_000;
const REQUEST_TIMEOUT_MS = 10_000;
const SESSION_KEY = 'camp.session';

export class CampAuthError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
  ) {
    super('Sign-in did not complete. Please try again.');
    this.name = 'CampAuthError';
  }
}

export function needsRefresh(tokens: Tokens, now: number): boolean {
  return tokens.expiresAt - now <= REFRESH_LEEWAY_MS;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object';

/** Parses a /oauth/token response body (RFC 6749 snake_case). */
export function parseTokenResponse(body: unknown, now: number): Tokens | null {
  if (!isRecord(body)) return null;
  const { access_token, refresh_token, expires_in } = body;
  if (typeof access_token !== 'string' || !access_token) return null;
  if (typeof refresh_token !== 'string' || !refresh_token) return null;
  if (typeof expires_in !== 'number' || !Number.isFinite(expires_in) || expires_in <= 0)
    return null;
  return {
    accessToken: access_token,
    refreshToken: refresh_token,
    expiresAt: now + expires_in * 1000,
  };
}

function parseStored(raw: string | null): Tokens | null {
  if (!raw) return null;
  try {
    const value: unknown = JSON.parse(raw);
    if (
      isRecord(value) &&
      typeof value.accessToken === 'string' &&
      typeof value.refreshToken === 'string' &&
      typeof value.expiresAt === 'number'
    ) {
      return {
        accessToken: value.accessToken,
        refreshToken: value.refreshToken,
        expiresAt: value.expiresAt,
      };
    }
  } catch {
    // A corrupt entry reads as signed out.
  }
  return null;
}

export class CampAuth {
  private refreshing: Promise<Tokens | null> | null = null;
  private signingIn = false;
  /** Bumped by signOut so an in-flight sign-in or refresh cannot write a session back. */
  private epoch = 0;
  private readonly now: () => number;

  constructor(
    private readonly settings: AuthSettings,
    private readonly deps: AuthDeps,
  ) {
    this.now = deps.now ?? Date.now;
  }

  private async post(
    path: string,
    init: RequestInit,
  ): Promise<{ ok: boolean; status: number; body: unknown }> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
    try {
      const response = await this.deps.fetch(new URL(path, this.settings.authUrl).toString(), {
        ...init,
        method: 'POST',
        signal: controller.signal,
      });
      const body: unknown = await response.json().catch(() => null);
      return { ok: response.ok, status: response.status, body };
    } finally {
      clearTimeout(timer);
    }
  }

  private async token(params: Record<string, string>): Promise<Tokens> {
    const { ok, status, body } = await this.post('/oauth/token', {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
      body: new URLSearchParams({ ...params, client_id: this.settings.clientId }).toString(),
    });
    if (!ok) {
      const code =
        isRecord(body) && typeof body.error === 'string' && /^[a-z_]{1,60}$/.test(body.error)
          ? body.error
          : 'token_request_failed';
      throw new CampAuthError(status, code);
    }
    const tokens = parseTokenResponse(body, this.now());
    if (!tokens) throw new CampAuthError(502, 'invalid_token_response');
    return tokens;
  }

  private async save(tokens: Tokens, epoch: number): Promise<void> {
    if (epoch !== this.epoch) throw new CampAuthError(401, 'session_ended');
    await this.deps.store.setItem(SESSION_KEY, JSON.stringify(tokens));
  }

  /** Opens the PlayaOS sign-in page. Resolves false when the member closes it. */
  async signIn(): Promise<boolean> {
    if (this.signingIn) return false;
    this.signingIn = true;
    const epoch = this.epoch;
    try {
      const pkce = await createPkcePair(this.deps.crypto);
      const { redirectUri } = this.settings;
      const result = await this.deps.openAuthSession(
        authorizeUrl({ ...this.settings, pkce }),
        redirectUri,
      );
      if (result.type !== 'success' || !('url' in result)) return false;
      const code = readCallback(result.url, redirectUri, pkce.state);
      if (!code) throw new CampAuthError(400, 'invalid_callback');
      const tokens = await this.token({
        grant_type: 'authorization_code',
        code,
        code_verifier: pkce.verifier,
        redirect_uri: redirectUri,
      });
      await this.save(tokens, epoch);
      return true;
    } finally {
      this.signingIn = false;
    }
  }

  async hasSession(): Promise<boolean> {
    return parseStored(await this.deps.store.getItem(SESSION_KEY)) !== null;
  }

  /**
   * A live access token, refreshed when it is about to expire. Null when signed out or when the
   * refresh token was rejected. Network failures throw, so an offline member keeps their session.
   */
  async getAccessToken(): Promise<string | null> {
    const tokens = parseStored(await this.deps.store.getItem(SESSION_KEY));
    if (!tokens) return null;
    if (!needsRefresh(tokens, this.now())) return tokens.accessToken;
    return (await this.refresh(tokens.refreshToken))?.accessToken ?? null;
  }

  /** One refresh at a time, so parallel requests cannot race refresh-token rotation. */
  private refresh(refreshToken: string): Promise<Tokens | null> {
    if (this.refreshing) return this.refreshing;
    const epoch = this.epoch;
    this.refreshing = (async () => {
      try {
        const tokens = await this.token({
          grant_type: 'refresh_token',
          refresh_token: refreshToken,
        });
        await this.save(tokens, epoch);
        return tokens;
      } catch (error) {
        if (error instanceof CampAuthError && error.code === 'invalid_grant') {
          if (epoch === this.epoch) await this.deps.store.removeItem(SESSION_KEY);
          return null;
        }
        throw error;
      } finally {
        this.refreshing = null;
      }
    })();
    return this.refreshing;
  }

  /** Forgets the session on this device, then asks PlayaOS to revoke it (best effort). */
  async signOut(): Promise<void> {
    this.epoch++;
    const tokens = parseStored(await this.deps.store.getItem(SESSION_KEY));
    await this.deps.store.removeItem(SESSION_KEY);
    if (!tokens) return;
    try {
      await this.post('/oauth/logout?scope=local', {
        headers: { Authorization: `Bearer ${tokens.accessToken}` },
      });
    } catch {
      // Already signed out locally; an offline logout still succeeds.
    }
  }
}
