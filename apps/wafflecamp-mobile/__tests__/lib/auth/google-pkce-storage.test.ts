import { afterEach, expect, it, vi } from 'vitest';
import { createHash, randomUUID } from 'node:crypto';

// Node already supplies URL; this test does not load native URL bridge bindings.
vi.mock('react-native-url-polyfill/auto', () => ({}));

vi.mock('react-native', () => ({
  Platform: { OS: 'ios' },
  AppState: { addEventListener: vi.fn() },
}));
vi.mock('@/lib/logger', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), captureException: vi.fn() },
}));
vi.mock('expo-linking', () => ({ createURL: () => 'wafflecamp:///' }));
vi.mock('expo-crypto', async () => {
  const crypto = await import('node:crypto');
  return {
    CryptoDigestAlgorithm: { SHA256: 'SHA-256' },
    CryptoEncoding: { BASE64: 'base64' },
    getRandomValues: vi.fn(<T extends Uint8Array | Uint32Array>(array: T): T => crypto.randomFillSync(array)),
    randomUUID: crypto.randomUUID,
    digestStringAsync: async (_algorithm: string, value: string) =>
      crypto.createHash('sha256').update(value).digest('base64'),
  };
});
const { openBrowser } = vi.hoisted(() => ({ openBrowser: vi.fn() }));
vi.mock('expo-web-browser', () => ({
  maybeCompleteAuthSession: vi.fn(),
  openAuthSessionAsync: openBrowser,
}));

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

it('exchanges an S256-bound code with the persisted native verifier after stale-session recovery', async () => {
  vi.resetModules();
  vi.stubGlobal('crypto', undefined);
  vi.stubEnv('EXPO_PUBLIC_SUPABASE_URL', 'https://test.supabase.co');
  vi.stubEnv('EXPO_PUBLIC_SUPABASE_ANON_KEY', 'test-anon-key');
  const { createChunkedSecureStorage } = await import('@/lib/auth/secure-storage');
  const storage = createChunkedSecureStorage();
  await storage.setItem('sb-test-auth-token', JSON.stringify({ stale: true }));

  let challenge = '';
  openBrowser.mockImplementation(async (url: string) => {
    const authorization = new URL(url);
    expect(authorization.searchParams.get('code_challenge_method')).toBe('s256');
    challenge = authorization.searchParams.get('code_challenge') ?? '';
    expect(challenge).toHaveLength(43);
    return { type: 'success', url: 'wafflecamp:///?code=one-time-code' };
  });
  const userId = randomUUID();
  const jwtHeader = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
  const jwtPayload = Buffer.from(JSON.stringify({ sub: userId, exp: Math.floor(Date.now() / 1000) + 3600 })).toString('base64url');
  const tokenFetch = vi.fn(async (url: RequestInfo | URL, options?: RequestInit) => {
    expect(String(url)).toContain('/auth/v1/token?grant_type=pkce');
    const body: Record<string, unknown> = JSON.parse(String(options?.body));
    expect(body.auth_code).toBe('one-time-code');
    if (typeof body.code_verifier !== 'string') throw new Error('Missing stored verifier');
    expect(createHash('sha256').update(body.code_verifier).digest('base64url')).toBe(challenge);
    return new Response(JSON.stringify({
      access_token: `${jwtHeader}.${jwtPayload}.${Buffer.from('test-signature').toString('base64url')}`, refresh_token: 'test-refresh',
      token_type: 'bearer', expires_in: 3600,
      user: { id: userId, aud: 'authenticated', app_metadata: {}, user_metadata: {}, created_at: new Date().toISOString() },
    }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  });
  vi.stubGlobal('fetch', tokenFetch);
  const { supabase } = await import('@/lib/supabase');
  try {
    const { signInWithGoogle } = await import('@/lib/auth/google');
    await signInWithGoogle();
    const nativeCrypto = await import('expo-crypto');
    expect(nativeCrypto.getRandomValues).toHaveBeenCalled();
    expect(tokenFetch).toHaveBeenCalledOnce();
    const { data } = await supabase.auth.getSession();
    expect(data.session?.user.id).toBe(userId);
    expect(await storage.getItem('sb-test-auth-token')).toContain('test-refresh');
  } finally {
    supabase.auth.stopAutoRefresh();
  }
});
