import { describe, expect, it, vi } from 'vitest';

import {
  type AuthDeps,
  CampAuth,
  CampAuthError,
  type FetchLike,
  needsRefresh,
  parseTokenResponse,
} from './auth';
import type { KeyValueStore } from './token-store';

const settings = {
  authUrl: 'https://auth.example.org',
  clientId: 'client-1',
  redirectUri: 'examplecamp://auth/callback',
};
const NOW = 1_000_000;

function memoryStore(): KeyValueStore & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    getItem: async (key) => data.get(key) ?? null,
    setItem: async (key, value) => {
      data.set(key, value);
    },
    removeItem: async (key) => {
      data.delete(key);
    },
  };
}

const jsonResponse = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

const tokenBody = (suffix: string) => ({
  access_token: `access-${suffix}`,
  refresh_token: `refresh-${suffix}`,
  expires_in: 3600,
  token_type: 'bearer',
});

function setup(overrides: Partial<AuthDeps> = {}) {
  const store = memoryStore();
  const fetchMock = vi.fn<FetchLike>(async () => jsonResponse(tokenBody('1')));
  const openAuthSession = vi.fn<AuthDeps['openAuthSession']>(async (url) => {
    const state = new URL(url).searchParams.get('state');
    return { type: 'success', url: `${settings.redirectUri}?code=the-code&state=${state}` };
  });
  const deps: AuthDeps = {
    store,
    crypto: {
      randomBytes: async (length) => new Uint8Array(length).fill(1),
      sha256Base64: async () => 'hash==',
    },
    openAuthSession,
    fetch: fetchMock,
    now: () => NOW,
    ...overrides,
  };
  return { auth: new CampAuth(settings, deps), store, fetchMock, openAuthSession };
}

const storeSession = (store: KeyValueStore, expiresAt: number) =>
  store.setItem(
    'camp.session',
    JSON.stringify({ accessToken: 'access-old', refreshToken: 'refresh-old', expiresAt }),
  );

const formOf = (init: RequestInit | undefined) =>
  Object.fromEntries(new URLSearchParams(String(init?.body)));

describe('parseTokenResponse', () => {
  it('reads the snake_case token response', () => {
    expect(parseTokenResponse(tokenBody('1'), NOW)).toEqual({
      accessToken: 'access-1',
      refreshToken: 'refresh-1',
      expiresAt: NOW + 3_600_000,
    });
  });

  it.each([
    null,
    {},
    { ...tokenBody('1'), expires_in: 0 },
    { ...tokenBody('1'), refresh_token: '' },
  ])('rejects %j', (body) => {
    expect(parseTokenResponse(body, NOW)).toBeNull();
  });
});

describe('needsRefresh', () => {
  it('refreshes within a minute of expiry', () => {
    expect(
      needsRefresh({ accessToken: 'a', refreshToken: 'r', expiresAt: NOW + 61_000 }, NOW),
    ).toBe(false);
    expect(
      needsRefresh({ accessToken: 'a', refreshToken: 'r', expiresAt: NOW + 60_000 }, NOW),
    ).toBe(true);
  });
});

describe('CampAuth.signIn', () => {
  it('exchanges the code with the PKCE verifier and stores the session', async () => {
    const { auth, store, fetchMock } = setup();
    await expect(auth.signIn()).resolves.toBe(true);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('https://auth.example.org/oauth/token');
    expect(formOf(init)).toEqual({
      grant_type: 'authorization_code',
      code: 'the-code',
      code_verifier: '01'.repeat(32),
      redirect_uri: settings.redirectUri,
      client_id: 'client-1',
    });
    expect(await auth.hasSession()).toBe(true);
    expect(JSON.parse(store.data.get('camp.session') ?? '{}').accessToken).toBe('access-1');
  });

  it('resolves false when the member closes the browser', async () => {
    const { auth, fetchMock } = setup({ openAuthSession: async () => ({ type: 'cancel' }) });
    await expect(auth.signIn()).resolves.toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('refuses a callback whose state does not match', async () => {
    const { auth } = setup({
      openAuthSession: async () => ({
        type: 'success',
        url: `${settings.redirectUri}?code=x&state=forged`,
      }),
    });
    await expect(auth.signIn()).rejects.toMatchObject({ code: 'invalid_callback' });
  });

  it('surfaces the token endpoint error code', async () => {
    const { auth } = setup({ fetch: async () => jsonResponse({ error: 'invalid_grant' }, 400) });
    await expect(auth.signIn()).rejects.toEqual(new CampAuthError(400, 'invalid_grant'));
  });

  it('does not trust an unreadable error or token body', async () => {
    const failing = setup({ fetch: async () => new Response('oops', { status: 500 }) });
    await expect(failing.auth.signIn()).rejects.toMatchObject({ code: 'token_request_failed' });
    const malformed = setup({ fetch: async () => jsonResponse({ access_token: 'only' }) });
    await expect(malformed.auth.signIn()).rejects.toMatchObject({ code: 'invalid_token_response' });
  });

  it('ignores a second sign-in while one is open', async () => {
    let finish: (value: { type: string }) => void = () => {};
    const { auth } = setup({ openAuthSession: () => new Promise((resolve) => (finish = resolve)) });
    const first = auth.signIn();
    await expect(auth.signIn()).resolves.toBe(false);
    finish({ type: 'dismiss' });
    await expect(first).resolves.toBe(false);
  });

  it('does not save a session when the member signed out mid sign-in', async () => {
    let finish: () => void = () => {};
    let opened: () => void = () => {};
    const browserOpen = new Promise<void>((resolve) => {
      opened = resolve;
    });
    const { auth, store } = setup({
      openAuthSession: (url) =>
        new Promise((resolve) => {
          const state = new URL(url).searchParams.get('state');
          finish = () =>
            resolve({ type: 'success', url: `${settings.redirectUri}?code=c&state=${state}` });
          opened();
        }),
    });
    const pending = auth.signIn();
    await browserOpen;
    await auth.signOut();
    finish();
    await expect(pending).rejects.toMatchObject({ code: 'session_ended' });
    expect(store.data.size).toBe(0);
  });
});

describe('CampAuth.getAccessToken', () => {
  it('is null when signed out or the stored session is corrupt', async () => {
    const { auth, store } = setup();
    await expect(auth.getAccessToken()).resolves.toBeNull();
    store.data.set('camp.session', '{not json');
    await expect(auth.getAccessToken()).resolves.toBeNull();
    await expect(auth.hasSession()).resolves.toBe(false);
  });

  it('returns a fresh token without a network call', async () => {
    const { auth, store, fetchMock } = setup();
    await storeSession(store, NOW + 3_600_000);
    await expect(auth.getAccessToken()).resolves.toBe('access-old');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('refreshes once for parallel callers when the token is about to expire', async () => {
    const { auth, store, fetchMock } = setup();
    await storeSession(store, NOW + 30_000);
    const tokens = await Promise.all([auth.getAccessToken(), auth.getAccessToken()]);
    expect(tokens).toEqual(['access-1', 'access-1']);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(formOf(fetchMock.mock.calls[0][1])).toEqual({
      grant_type: 'refresh_token',
      refresh_token: 'refresh-old',
      client_id: 'client-1',
    });
  });

  it('signs out when the refresh token is rejected', async () => {
    const { auth, store } = setup({
      fetch: async () => jsonResponse({ error: 'invalid_grant' }, 400),
    });
    await storeSession(store, NOW);
    await expect(auth.getAccessToken()).resolves.toBeNull();
    expect(store.data.size).toBe(0);
  });

  it('keeps the session when the refresh fails for a transient reason', async () => {
    const { auth, store } = setup({
      fetch: async () => {
        throw new TypeError('offline');
      },
    });
    await storeSession(store, NOW);
    await expect(auth.getAccessToken()).rejects.toThrow('offline');
    expect(store.data.size).toBe(1);
  });
});

describe('CampAuth.signOut', () => {
  it('forgets the session, then revokes it', async () => {
    const { auth, store, fetchMock } = setup();
    await storeSession(store, NOW + 3_600_000);
    await auth.signOut();
    expect(store.data.size).toBe(0);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('https://auth.example.org/oauth/logout?scope=local');
    expect(init?.headers).toEqual({ Authorization: 'Bearer access-old' });
  });

  it('succeeds offline and without a session', async () => {
    const offline = setup({
      fetch: async () => {
        throw new TypeError('offline');
      },
    });
    await storeSession(offline.store, NOW + 3_600_000);
    await expect(offline.auth.signOut()).resolves.toBeUndefined();
    const empty = setup();
    await empty.auth.signOut();
    expect(empty.fetchMock).not.toHaveBeenCalled();
  });
});
