import * as Crypto from 'expo-crypto';
import * as WebBrowser from 'expo-web-browser';
import type { PlayaosAuthConfig } from './playaos-config';
import { createChunkedSecureStorage } from './secure-storage';

interface AuthStorage {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
  removeItem(key: string): Promise<void>;
}

interface OAuthTransaction {
  state: string;
  verifier: string;
  createdAt: number;
}

export interface PlayaosTokens {
  accessToken: string;
  refreshToken: string;
  expiresAt: number;
}

export interface PlayaosMemberIdentity {
  id: string;
  email: string;
  name: string | null;
  role: 'applicant' | 'member' | 'admin' | 'super_admin';
  status: string;
}

const TRANSACTION_TTL_MS = 10 * 60 * 1000;
const TOKEN_TIMEOUT_MS = 10_000;
const REFRESH_LEEWAY_MS = 60_000;

export class PlayaosAuthError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
  ) {
    super('Could not complete sign-in. Please try again.');
    this.name = 'PlayaosAuthError';
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object';
}

function parseTokens(value: unknown): PlayaosTokens | null {
  if (
    !isRecord(value) ||
    typeof value.accessToken !== 'string' ||
    !value.accessToken ||
    typeof value.refreshToken !== 'string' ||
    !value.refreshToken ||
    typeof value.expiresAt !== 'number' ||
    !Number.isFinite(value.expiresAt)
  )
    return null;
  return {
    accessToken: value.accessToken,
    refreshToken: value.refreshToken,
    expiresAt: value.expiresAt,
  };
}

async function randomValue(): Promise<string> {
  const bytes = await Crypto.getRandomBytesAsync(32);
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

/** Native public OAuth client. Tokens and pending PKCE transactions never use the legacy session key. */
export class PlayaosNativeAuth {
  private refreshPromise: Promise<PlayaosTokens> | null = null;
  private signingIn = false;
  private completing = false;
  private epoch = 0;
  private readonly sessionKey: string;
  private readonly transactionKey: string;

  constructor(
    private readonly config: PlayaosAuthConfig,
    private readonly storage: AuthStorage = createChunkedSecureStorage(),
  ) {
    const namespace = encodeURIComponent(
      `${config.authUrl}|${config.apiUrl}|${config.clientId}`,
    ).replace(/%/g, '_');
    this.sessionKey = `playaos.session.${namespace}`;
    this.transactionKey = `playaos.transaction.${namespace}`;
  }

  private async requestJson(
    url: string,
    init: RequestInit,
  ): Promise<{ response: Response; body: unknown }> {
    // React Native's AbortSignal polyfill does not implement the browser timeout() static method.
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), TOKEN_TIMEOUT_MS);
    try {
      const response = await fetch(url, { ...init, signal: controller.signal });
      const body: unknown = await response.json().catch(() => null);
      return { response, body };
    } finally {
      clearTimeout(timeout);
    }
  }

  private async postToken(params: Record<string, string>): Promise<PlayaosTokens> {
    const { response, body } = await this.requestJson(`${this.config.authUrl}/oauth/token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
      body: new URLSearchParams({ ...params, client_id: this.config.clientId }).toString(),
      redirect: 'error',
    });
    if (!response.ok) {
      const code =
        isRecord(body) && typeof body.error === 'string' && /^[a-z_]{1,60}$/.test(body.error)
          ? body.error
          : 'token_request_failed';
      throw new PlayaosAuthError(response.status, code);
    }
    if (
      !isRecord(body) ||
      typeof body.access_token !== 'string' ||
      !body.access_token ||
      typeof body.refresh_token !== 'string' ||
      !body.refresh_token ||
      typeof body.expires_in !== 'number' ||
      !Number.isFinite(body.expires_in) ||
      body.expires_in <= 0
    ) {
      throw new PlayaosAuthError(502, 'invalid_token_response');
    }
    return {
      accessToken: body.access_token,
      refreshToken: body.refresh_token,
      expiresAt: Date.now() + body.expires_in * 1000,
    };
  }

  async signIn(): Promise<PlayaosTokens | null> {
    if (this.signingIn) return null;
    this.signingIn = true;
    const epoch = this.epoch;
    try {
      const transaction: OAuthTransaction = {
        state: await randomValue(),
        verifier: await randomValue(),
        createdAt: Date.now(),
      };
      const challenge = (
        await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, transaction.verifier, {
          encoding: Crypto.CryptoEncoding.BASE64,
        })
      )
        .replace(/\+/g, '-')
        .replace(/\//g, '_')
        .replace(/=+$/, '');
      if (epoch !== this.epoch) throw new PlayaosAuthError(401, 'session_ended');
      await this.storage.setItem(this.transactionKey, JSON.stringify(transaction));
      const url = new URL(`${this.config.authUrl}/oauth/authorize`);
      url.search = new URLSearchParams({
        client_id: this.config.clientId,
        redirect_uri: this.config.redirectUri,
        response_type: 'code',
        scope: 'openid profile email',
        state: transaction.state,
        code_challenge: challenge,
        code_challenge_method: 'S256',
      }).toString();
      const result = await WebBrowser.openAuthSessionAsync(url.toString(), this.config.redirectUri);
      if (result.type !== 'success') return null;
      if (epoch !== this.epoch) throw new PlayaosAuthError(401, 'session_ended');
      return await this.completeSignIn(result.url);
    } finally {
      try {
        await this.storage.removeItem(this.transactionKey);
      } finally {
        this.signingIn = false;
      }
    }
  }

  /** Also usable by the callback route after the process is restored during a browser round trip. */
  async completeSignIn(callback: string): Promise<PlayaosTokens> {
    if (this.completing) throw new PlayaosAuthError(400, 'callback_already_processing');
    this.completing = true;
    try {
      const epoch = this.epoch;
      const raw = await this.storage.getItem(this.transactionKey);
      // Consume before any network request: duplicate callbacks cannot redeem a code twice.
      await this.storage.removeItem(this.transactionKey);
      let transaction: unknown;
      try {
        transaction = raw ? JSON.parse(raw) : null;
      } catch {
        transaction = null;
      }
      let url: URL;
      try {
        url = new URL(callback);
      } catch {
        throw new PlayaosAuthError(400, 'invalid_callback');
      }
      const expected = new URL(this.config.redirectUri);
      if (
        url.protocol !== expected.protocol ||
        url.host !== expected.host ||
        url.pathname !== expected.pathname ||
        url.username ||
        url.password ||
        url.hash ||
        !isRecord(transaction) ||
        typeof transaction.state !== 'string' ||
        typeof transaction.verifier !== 'string' ||
        typeof transaction.createdAt !== 'number' ||
        Date.now() - transaction.createdAt > TRANSACTION_TTL_MS ||
        transaction.createdAt > Date.now() ||
        url.searchParams.getAll('state').length !== 1 ||
        url.searchParams.get('state') !== transaction.state ||
        url.searchParams.getAll('code').length !== 1 ||
        !url.searchParams.get('code') ||
        url.searchParams.has('error')
      )
        throw new PlayaosAuthError(400, 'invalid_callback');
      const tokens = await this.postToken({
        grant_type: 'authorization_code',
        code: url.searchParams.get('code') ?? '',
        code_verifier: transaction.verifier,
        redirect_uri: this.config.redirectUri,
      });
      // Camp membership is authoritative at the API, not JWT metadata or a cached role.
      await this.getMember(tokens.accessToken);
      if (epoch !== this.epoch) throw new PlayaosAuthError(401, 'session_ended');
      await this.storage.setItem(this.sessionKey, JSON.stringify(tokens));
      return tokens;
    } finally {
      this.completing = false;
    }
  }

  async getMember(accessToken: string): Promise<PlayaosMemberIdentity> {
    const { response, body } = await this.requestJson(`${this.config.apiUrl}/api/member/whoami`, {
      headers: { Authorization: `Bearer ${accessToken}` },
      redirect: 'error',
    });
    if (!response.ok) throw new PlayaosAuthError(response.status, 'membership_unavailable');
    if (
      !isRecord(body) ||
      typeof body.id !== 'string' ||
      !body.id ||
      typeof body.email !== 'string' ||
      !(body.name === null || typeof body.name === 'string') ||
      !['applicant', 'member', 'admin', 'super_admin'].includes(String(body.role)) ||
      typeof body.status !== 'string'
    )
      throw new PlayaosAuthError(502, 'invalid_member_response');
    return {
      id: body.id,
      email: body.email,
      name: body.name,
      role: body.role as PlayaosMemberIdentity['role'],
      status: body.status,
    };
  }

  async getTokens(): Promise<PlayaosTokens | null> {
    const raw = await this.storage.getItem(this.sessionKey);
    if (!raw) return null;
    let tokens: PlayaosTokens | null;
    try {
      tokens = parseTokens(JSON.parse(raw));
    } catch {
      tokens = null;
    }
    if (!tokens) throw new PlayaosAuthError(401, 'invalid_stored_session');
    if (tokens.expiresAt - Date.now() > REFRESH_LEEWAY_MS) return tokens;
    return this.refresh(tokens.refreshToken);
  }

  /** One refresh in flight, so parallel API requests cannot race refresh-token rotation. */
  async refresh(refreshToken: string): Promise<PlayaosTokens> {
    if (this.refreshPromise) return this.refreshPromise;
    const epoch = this.epoch;
    this.refreshPromise = (async () => {
      try {
        const tokens = await this.postToken({
          grant_type: 'refresh_token',
          refresh_token: refreshToken,
        });
        if (epoch !== this.epoch) throw new PlayaosAuthError(401, 'session_ended');
        await this.storage.setItem(this.sessionKey, JSON.stringify(tokens));
        return tokens;
      } catch (error) {
        // Keep credentials on transient network/server errors so offline users can retry.
        if (
          error instanceof PlayaosAuthError &&
          error.code === 'invalid_grant' &&
          epoch === this.epoch
        ) {
          await this.storage.removeItem(this.sessionKey);
        }
        throw error;
      } finally {
        this.refreshPromise = null;
      }
    })();
    return this.refreshPromise;
  }

  async signOut(): Promise<void> {
    this.epoch++;
    const raw = await this.storage.getItem(this.sessionKey);
    await this.storage.removeItem(this.sessionKey);
    await this.storage.removeItem(this.transactionKey);
    let tokens: PlayaosTokens | null;
    try {
      tokens = raw ? parseTokens(JSON.parse(raw)) : null;
    } catch {
      tokens = null;
    }
    if (!tokens) return;
    try {
      await this.requestJson(`${this.config.authUrl}/oauth/logout?scope=local`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${tokens.accessToken}` },
        redirect: 'error',
      });
    } catch {
      /* Local credentials are already removed; offline logout still succeeds. */
    }
  }
}
