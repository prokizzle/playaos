import { describe, it, expect, vi, beforeEach } from 'vitest';

const AUTH_URL = 'https://accounts.google.com/auth?code_challenge=challenge&code_challenge_method=s256';

const mockSignInWithOAuth = vi.fn();
const mockExchangeCodeForSession = vi.fn();
const mockSetSession = vi.fn();
const mockInitialize = vi.fn().mockResolvedValue({ error: null });

vi.mock('expo-crypto', async () => {
  const { createHash } = await import('node:crypto');
  return {
    CryptoDigestAlgorithm: { SHA256: 'SHA-256' },
    CryptoEncoding: { BASE64: 'base64' },
    digestStringAsync: async (_algorithm: string, value: string) => createHash('sha256').update(value).digest('base64'),
  };
});

vi.mock('@/lib/supabase', () => ({
  supabase: {
    auth: {
      signInWithOAuth: (...args: unknown[]) => mockSignInWithOAuth(...args),
      exchangeCodeForSession: (...args: unknown[]) => mockExchangeCodeForSession(...args),
      setSession: (...args: unknown[]) => mockSetSession(...args),
      initialize: (...args: unknown[]) => mockInitialize(...args),
    },
  },
}));

vi.mock('expo-linking', () => ({
  createURL: vi.fn(() => 'wafflecamp:///'),
}));

const mockOpenAuthSessionAsync = vi.fn();
vi.mock('expo-web-browser', () => ({
  maybeCompleteAuthSession: vi.fn(),
  openAuthSessionAsync: (...args: unknown[]) => mockOpenAuthSessionAsync(...args),
}));

vi.mock('@/lib/logger', () => ({
  logger: {
    captureException: vi.fn(),
    error: vi.fn(),
    warn: vi.fn(),
    info: vi.fn(),
  },
}));

import { signInWithGoogle } from '@/lib/auth/google';
import { logger } from '@/lib/logger';

beforeEach(() => {
  vi.clearAllMocks();
  mockInitialize.mockReset().mockResolvedValue({ error: null });
  mockSignInWithOAuth.mockReset();
  mockExchangeCodeForSession.mockReset();
  mockSetSession.mockReset();
  mockOpenAuthSessionAsync.mockReset();
});

describe('signInWithGoogle', () => {
  it('uses the verifier belonging to this OAuth flow', async () => {
    mockSignInWithOAuth.mockResolvedValue({ data: { url: AUTH_URL, flowId: 'google-flow-123' }, error: null });
    mockOpenAuthSessionAsync.mockResolvedValue({ type: 'success', url: 'wafflecamp:///?code=flow-code' });
    mockExchangeCodeForSession.mockResolvedValue({ error: null });
    await signInWithGoogle();
    expect(mockExchangeCodeForSession).toHaveBeenCalledWith('flow-code', { flowId: 'google-flow-123' });
  });

  it('hashes the native plain challenge before any browser request', async () => {
    const verifier = 'native-verifier-'.repeat(4);
    const url = new URL('https://accounts.google.com/auth');
    url.searchParams.set('code_challenge', verifier);
    url.searchParams.set('code_challenge_method', 'plain');
    mockSignInWithOAuth.mockResolvedValue({ data: { url: url.toString() }, error: null });
    mockOpenAuthSessionAsync.mockResolvedValue({ type: 'cancel' });
    await signInWithGoogle();
    const opened = new URL(mockOpenAuthSessionAsync.mock.calls[0][0]);
    const { createHash } = await import('node:crypto');
    expect(opened.searchParams.get('code_challenge_method')).toBe('s256');
    expect(opened.searchParams.get('code_challenge')).toBe(createHash('sha256').update(verifier).digest('base64url'));
  });

  it('finishes session recovery before a new verifier can be created', async () => {
    const recovery = Promise.withResolvers<{ error: null }>();
    mockInitialize.mockReturnValueOnce(recovery.promise);
    mockSignInWithOAuth.mockResolvedValue({ data: { url: AUTH_URL }, error: null });
    mockOpenAuthSessionAsync.mockResolvedValue({ type: 'cancel' });
    const pending = signInWithGoogle();
    const startedEarly = mockSignInWithOAuth.mock.calls.length > 0;
    recovery.resolve({ error: null });
    await pending;
    expect(startedEarly).toBe(false);
    expect(mockSignInWithOAuth).toHaveBeenCalledOnce();
  });

  it('exchanges code for session via PKCE flow', async () => {
    mockSignInWithOAuth.mockResolvedValue({
      data: { url: AUTH_URL },
      error: null,
    });
    mockOpenAuthSessionAsync.mockResolvedValue({
      type: 'success',
      url: 'wafflecamp:///?code=test-code',
    });
    mockExchangeCodeForSession.mockResolvedValue({ error: null });

    await signInWithGoogle();

    expect(mockExchangeCodeForSession).toHaveBeenCalledWith('test-code');
    expect(mockSetSession).not.toHaveBeenCalled();
  });

  it('rejects bearer tokens from custom-scheme callbacks', async () => {
    mockSignInWithOAuth.mockResolvedValue({ data: { url: AUTH_URL }, error: null });
    mockOpenAuthSessionAsync.mockResolvedValue({
      type: 'success',
      url: 'wafflecamp:///#access_token=unsafe-access&refresh_token=unsafe-refresh',
    });
    await expect(signInWithGoogle()).rejects.toThrow('no credentials');
    expect(mockSetSession).not.toHaveBeenCalled();
    expect(mockExchangeCodeForSession).not.toHaveBeenCalled();
  });

  it('throws and logs when OAuth init fails', async () => {
    const oauthError = new Error('OAuth failed');
    mockSignInWithOAuth.mockResolvedValue({
      data: { url: null },
      error: oauthError,
    });

    await expect(signInWithGoogle()).rejects.toThrow('OAuth failed');
    expect(logger.captureException).toHaveBeenCalledWith(oauthError, {
      context: 'google-oauth-init',
    });
  });

  it('throws and logs when code exchange fails', async () => {
    const exchangeError = new Error('Exchange failed');
    mockSignInWithOAuth.mockResolvedValue({
      data: { url: AUTH_URL },
      error: null,
    });
    mockOpenAuthSessionAsync.mockResolvedValue({
      type: 'success',
      url: 'wafflecamp:///?code=bad-code',
    });
    mockExchangeCodeForSession.mockResolvedValue({ error: exchangeError });

    await expect(signInWithGoogle()).rejects.toThrow('Exchange failed');
    expect(logger.captureException).toHaveBeenCalledWith(exchangeError, {
      context: 'google-code-exchange',
    });
  });

  it.each([
    'https://accounts.google.com/auth',
    'https://accounts.google.com/auth?code_challenge_method=s256',
    'https://accounts.google.com/auth?code_challenge=challenge&code_challenge_method=unknown',
  ])('rejects an authorization URL without secure PKCE: %s', async (url) => {
    mockSignInWithOAuth.mockResolvedValue({ data: { url }, error: null });
    await expect(signInWithGoogle()).rejects.toThrow('Secure sign-in');
    expect(mockOpenAuthSessionAsync).not.toHaveBeenCalled();
  });

  it('handles an unparseable callback URL without crashing the diagnostics', async () => {
    mockSignInWithOAuth.mockResolvedValue({
      data: { url: AUTH_URL },
      error: null,
    });
    // A success result whose URL can't be parsed — the sanitized callback log
    // must degrade to { unparseable: true } rather than throw from describeCallback.
    mockOpenAuthSessionAsync.mockResolvedValue({ type: 'success', url: 'not a url' });

    await expect(signInWithGoogle()).rejects.toThrow();
    expect(vi.mocked(logger).info).toHaveBeenCalledWith(
      'Google OAuth callback',
      expect.objectContaining({ unparseable: true }),
    );
  });

  it('throws when callback has neither code nor tokens', async () => {
    mockSignInWithOAuth.mockResolvedValue({
      data: { url: AUTH_URL },
      error: null,
    });
    mockOpenAuthSessionAsync.mockResolvedValue({
      type: 'success',
      url: 'wafflecamp:///',
    });

    await expect(signInWithGoogle()).rejects.toThrow(
      'Sign-in completed but no credentials were received. Please try again.',
    );
    expect(vi.mocked(logger).error).toHaveBeenCalledWith(
      'Google OAuth callback missing authorization code',
      expect.objectContaining({ scheme: 'wafflecamp:', hasCode: false, hasAccessToken: false }),
    );
  });

  it('returns silently and does not capture ERR_WEB_BROWSER_REDIRECT errors', async () => {
    mockSignInWithOAuth.mockResolvedValue({
      data: { url: AUTH_URL },
      error: null,
    });
    mockOpenAuthSessionAsync.mockRejectedValue(
      new Error('ERR_WEB_BROWSER_REDIRECT: session already active'),
    );

    await expect(signInWithGoogle()).resolves.toBeUndefined();
    expect(logger.captureException).not.toHaveBeenCalled();
    expect(vi.mocked(logger).warn).toHaveBeenCalledWith('Handled WebBrowser state error', {
      raw: 'ERR_WEB_BROWSER_REDIRECT: session already active',
    });
  });

  it('returns silently and does not capture invalid state errors', async () => {
    mockSignInWithOAuth.mockResolvedValue({
      data: { url: AUTH_URL },
      error: null,
    });
    mockOpenAuthSessionAsync.mockRejectedValue(
      new Error("The WebBrowser's auth session is in an invalid state with a redirect handler set"),
    );

    await expect(signInWithGoogle()).resolves.toBeUndefined();
    expect(logger.captureException).not.toHaveBeenCalled();
  });

  it('second concurrent call returns immediately without invoking openAuthSessionAsync twice', async () => {
    let releaseOAuth!: (value: { data: { url: string }; error: null }) => void;
    const blockedOAuth = new Promise<{ data: { url: string }; error: null }>(
      (resolve) => { releaseOAuth = resolve; },
    );
    mockSignInWithOAuth.mockReturnValueOnce(blockedOAuth);
    mockOpenAuthSessionAsync.mockResolvedValue({ type: 'cancel' });

    // Start first call but do not await it yet
    const call1 = signInWithGoogle();

    // Second call should return immediately (sessionActive guard)
    await signInWithGoogle();
    expect(mockSignInWithOAuth).toHaveBeenCalledTimes(1);
    expect(mockOpenAuthSessionAsync).not.toHaveBeenCalled();

    // Release the first call and clean up
    releaseOAuth({ data: { url: AUTH_URL }, error: null });
    await call1;
  });
});
