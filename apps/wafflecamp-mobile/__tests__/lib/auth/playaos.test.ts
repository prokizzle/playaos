import { createHash, randomBytes } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
const { browser, fetchMock } = vi.hoisted(() => ({ browser: vi.fn(), fetchMock: vi.fn() }));
vi.mock('expo-web-browser', () => ({ openAuthSessionAsync: browser }));
vi.mock('expo-crypto', () => ({
  CryptoDigestAlgorithm: { SHA256: 'SHA256' }, CryptoEncoding: { BASE64: 'base64' },
  getRandomBytesAsync: async (size: number) => randomBytes(size),
  digestStringAsync: async (_algorithm: string, value: string) =>
    createHash('sha256').update(value).digest('base64'),
}));
import { PlayaosAuthError, PlayaosNativeAuth } from '@/lib/auth/playaos';

const config = { authUrl: 'https://auth.playaos.test', apiUrl: 'https://members.wafflecamp.test',
  clientId: 'mobile-public-client', redirectUri: 'wafflecamp://auth/playaos/callback' };
const member = { id: 'camp-profile', name: 'Camper', email: 'camper@example.test', role: 'member', status: 'active' };
let data: Map<string, string>;
let auth: PlayaosNativeAuth;
let authorizeUrl: URL;
function json(body: unknown, status = 200) { return new Response(JSON.stringify(body), { status }); }
function tokenResponse() { return json({ access_token: 'access', refresh_token: 'refresh', expires_in: 3600 }); }
function callback(state: string) { return `${config.redirectUri}?code=one-time-code&state=${state}`; }
beforeEach(() => {
  vi.resetAllMocks();
  vi.useRealTimers();
  vi.stubGlobal('fetch', fetchMock);
  data = new Map();
  auth = new PlayaosNativeAuth(config, {
    getItem: async key => data.get(key) ?? null,
    setItem: async (key, value) => { data.set(key, value); },
    removeItem: async key => { data.delete(key); },
  });
  browser.mockImplementation(async (url: string) => {
    authorizeUrl = new URL(url);
    return { type: 'success', url: callback(authorizeUrl.searchParams.get('state') ?? '') };
  });
  fetchMock.mockImplementation(async (url: string) => url.endsWith('/whoami') ? json(member) : tokenResponse());
});

afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe('native public PlayaOS OAuth', () => {
  it('uses S256 and a public code grant, verifies membership, then persists separately', async () => {
    data.set('legacy-session', 'legacy credentials');
    const tokens = await auth.signIn();
    expect(authorizeUrl.pathname).toBe('/oauth/authorize');
    expect(authorizeUrl.searchParams.get('code_challenge_method')).toBe('S256');
    expect(authorizeUrl.searchParams.get('redirect_uri')).toBe(config.redirectUri);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    const form = new URLSearchParams(String(init.body));
    expect(url).toBe(`${config.authUrl}/oauth/token`);
    expect(form.get('client_id')).toBe(config.clientId);
    expect(form.get('client_secret')).toBeNull();
    expect(form.get('grant_type')).toBe('authorization_code');
    expect(form.get('code_verifier')).toMatch(/^[a-f0-9]{64}$/);
    expect(authorizeUrl.searchParams.get('code_challenge')).toBe(
      createHash('sha256').update(form.get('code_verifier') ?? '').digest('base64url'));
    expect(fetchMock.mock.calls[1][1].headers).toEqual({ Authorization: 'Bearer access' });
    expect(await auth.getMember('access')).toEqual(member);
    expect(await auth.getTokens()).toEqual(tokens);
    expect(data.get('legacy-session')).toBe('legacy credentials');
    expect([...data.keys()].some(key => key.startsWith('playaos.transaction.'))).toBe(false);
  });

  it.each(['state mismatch', 'wrong host', 'wrong path', 'duplicate code', 'fragment tokens', 'expired'])
    ('rejects %s before exchanging or storing tokens', async kind => {
      browser.mockImplementation(async (url: string) => {
        const state = new URL(url).searchParams.get('state') ?? '';
        let returned = callback(state);
        if (kind === 'state mismatch') returned = callback('attacker');
        if (kind === 'wrong host') returned = returned.replace('://auth/', '://evil/');
        if (kind === 'wrong path') returned = returned.replace('/playaos/callback', '/other');
        if (kind === 'duplicate code') returned += '&code=second';
        if (kind === 'fragment tokens') returned += '#access_token=unsafe';
        if (kind === 'expired') vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 11 * 60 * 1000);
        return { type: 'success', url: returned };
      });
      await expect(auth.signIn()).rejects.toMatchObject({ code: 'invalid_callback' });
      expect(fetchMock).not.toHaveBeenCalled();
      expect(await auth.getTokens()).toBeNull();
    });

  it('does not persist credentials when the API rejects camp membership', async () => {
    fetchMock.mockResolvedValueOnce(tokenResponse()).mockResolvedValueOnce(json({}, 403));
    await expect(auth.signIn()).rejects.toMatchObject({ status: 403, code: 'membership_unavailable' });
    expect(await auth.getTokens()).toBeNull();
  });

  it('rejects malformed token responses', async () => {
    fetchMock.mockResolvedValueOnce(json({ access_token: 'only-access', expires_in: 3600 }));
    await expect(auth.signIn()).rejects.toMatchObject({ code: 'invalid_token_response' });
    expect(await auth.getTokens()).toBeNull();
  });

  it('cleans cancelled transactions without touching the existing session', async () => {
    const existing = await auth.signIn();
    browser.mockResolvedValueOnce({ type: 'cancel' });
    expect(await auth.signIn()).toBeNull();
    expect(await auth.getTokens()).toEqual(existing);
    expect([...data.keys()].some(key => key.startsWith('playaos.transaction.'))).toBe(false);
  });

  it('cannot redeem a consumed callback again', async () => {
    await auth.signIn();
    await expect(auth.completeSignIn(callback(authorizeUrl.searchParams.get('state') ?? '')))
      .rejects.toMatchObject({ code: 'invalid_callback' });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('coalesces concurrent refreshes and persists rotated credentials', async () => {
    await auth.signIn();
    fetchMock.mockClear();
    fetchMock.mockResolvedValue(json({ access_token: 'rotated-access', refresh_token: 'rotated-refresh', expires_in: 3600 }));
    const [a, b] = await Promise.all([auth.refresh('refresh'), auth.refresh('refresh')]);
    expect(a).toEqual(b);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(await auth.getTokens()).toEqual(a);
  });

  it('refreshes an expired restored session using the public client grant', async () => {
    await auth.signIn();
    for (const [key, raw] of data.entries()) {
      if (key.startsWith('playaos.session.')) {
        data.set(key, JSON.stringify({ ...JSON.parse(raw), expiresAt: Date.now() - 1 }));
      }
    }
    fetchMock.mockClear();
    const refreshed = await auth.getTokens();
    expect(refreshed?.expiresAt).toBeGreaterThan(Date.now());
    const form = new URLSearchParams(String(fetchMock.mock.calls[0][1].body));
    expect(form.get('grant_type')).toBe('refresh_token');
    expect(form.get('client_id')).toBe(config.clientId);
    expect(form.get('client_secret')).toBeNull();
  });

  it('does not restore another OAuth client or member API host session', async () => {
    await auth.signIn();
    const storage = {
      getItem: async (key: string) => data.get(key) ?? null,
      setItem: async (key: string, value: string) => { data.set(key, value); },
      removeItem: async (key: string) => { data.delete(key); },
    };
    const otherClient = new PlayaosNativeAuth({ ...config, clientId: 'another-client' }, storage);
    const otherHost = new PlayaosNativeAuth({ ...config, apiUrl: 'https://other-camp.test' }, storage);
    expect(await otherClient.getTokens()).toBeNull();
    expect(await otherHost.getTokens()).toBeNull();
    expect(await auth.getTokens()).not.toBeNull();
  });

  it.each(['not-json', '{}'])('rejects corrupted stored session %s without touching legacy credentials', async value => {
    await auth.signIn();
    data.set('legacy-session', 'unchanged');
    for (const key of data.keys()) if (key.startsWith('playaos.session.')) data.set(key, value);
    await expect(auth.getTokens()).rejects.toMatchObject({ code: 'invalid_stored_session' });
    await auth.signOut();
    expect(await auth.getTokens()).toBeNull();
    expect(data.get('legacy-session')).toBe('unchanged');
  });

  it('ends the local session even when remote logout is offline', async () => {
    await auth.signIn();
    fetchMock.mockRejectedValueOnce(new Error('Network request failed'));
    await expect(auth.signOut()).resolves.toBeUndefined();
    expect(await auth.getTokens()).toBeNull();
  });

  it('ignores a second sign-in while browser authorization is pending', async () => {
    let finish: ((result: { type: string }) => void) | undefined;
    browser.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    const first = auth.signIn();
    await vi.waitFor(() => expect(browser).toHaveBeenCalledOnce());
    expect(await auth.signIn()).toBeNull();
    finish?.({ type: 'cancel' });
    await first;
    expect(browser).toHaveBeenCalledOnce();
  });

  it('does not restore a session after sign-out during the browser round trip', async () => {
    let finish: ((result: { type: string; url: string }) => void) | undefined;
    browser.mockImplementationOnce((url: string) => {
      authorizeUrl = new URL(url);
      return new Promise(resolve => { finish = resolve; });
    });
    const first = auth.signIn();
    await vi.waitFor(() => expect(browser).toHaveBeenCalledOnce());
    await auth.signOut();
    finish?.({ type: 'success', url: callback(authorizeUrl.searchParams.get('state') ?? '') });
    await expect(first).rejects.toMatchObject({ code: 'session_ended' });
    expect(await auth.getTokens()).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('rejects malformed callbacks without exposing callback credentials in errors', async () => {
    browser.mockResolvedValueOnce({ type: 'success', url: 'not a URL with secret-code' });
    await expect(auth.signIn()).rejects.toMatchObject({ code: 'invalid_callback' });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('rejects malformed membership responses before persisting tokens', async () => {
    fetchMock.mockResolvedValueOnce(tokenResponse()).mockResolvedValueOnce(json({ ...member, role: 'unsupported' }));
    await expect(auth.signIn()).rejects.toMatchObject({ code: 'invalid_member_response' });
    expect(await auth.getTokens()).toBeNull();
  });

  it('works with the native AbortSignal polyfill without a timeout static method', async () => {
    vi.stubGlobal('AbortSignal', {});
    expect(await auth.getMember('access')).toEqual(member);
  });

  it('aborts a hung membership request and releases its timeout', async () => {
    vi.useFakeTimers();
    fetchMock.mockImplementationOnce((_url: string, init: RequestInit) =>
      new Promise((_resolve, reject) => {
        init.signal?.addEventListener('abort', () => reject(new Error('request aborted')));
      }));
    const check = expect(auth.getMember('access')).rejects.toThrow('request aborted');
    await vi.advanceTimersByTimeAsync(10_000);
    await check;
    expect(vi.getTimerCount()).toBe(0);
    vi.useRealTimers();
  });

  it('sanitizes unexpected token errors rather than including server response secrets', async () => {
    fetchMock.mockResolvedValueOnce(json({ error: 'sensitive token material' }, 400));
    await expect(auth.signIn()).rejects.toMatchObject({ code: 'token_request_failed' });
  });

  it('preserves the stored session on transient refresh failure', async () => {
    const existing = await auth.signIn();
    fetchMock.mockResolvedValueOnce(json({ error: 'server_error' }, 503));
    await expect(auth.refresh('refresh')).rejects.toBeInstanceOf(PlayaosAuthError);
    expect(await auth.getTokens()).toEqual(existing);
  });

  it('removes credentials when a refresh token is revoked', async () => {
    await auth.signIn();
    fetchMock.mockResolvedValueOnce(json({ error: 'invalid_grant' }, 400));
    await expect(auth.refresh('refresh')).rejects.toMatchObject({ code: 'invalid_grant' });
    expect(await auth.getTokens()).toBeNull();
  });

  it('prevents an in-flight refresh from restoring a signed-out session', async () => {
    await auth.signIn();
    let finish: ((response: Response) => void) | undefined;
    fetchMock.mockImplementationOnce(() => new Promise<Response>(resolve => { finish = resolve; }));
    const refreshing = auth.refresh('refresh');
    await auth.signOut();
    finish?.(tokenResponse());
    await expect(refreshing).rejects.toMatchObject({ code: 'session_ended' });
    expect(await auth.getTokens()).toBeNull();
  });

  it('rejects a duplicate callback while the first exchange is still in flight', async () => {
    let finish: ((response: Response) => void) | undefined;
    fetchMock.mockImplementationOnce(() => new Promise<Response>(resolve => { finish = resolve; }));
    const signingIn = auth.signIn();
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledOnce());
    await expect(auth.completeSignIn(callback(authorizeUrl.searchParams.get('state') ?? '')))
      .rejects.toMatchObject({ code: 'callback_already_processing' });
    finish?.(tokenResponse());
    await signingIn;
  });
});
