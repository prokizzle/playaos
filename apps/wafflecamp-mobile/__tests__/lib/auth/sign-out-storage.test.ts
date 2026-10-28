import { createClient } from '@supabase/supabase-js';
import { afterEach, expect, it, vi } from 'vitest';
import { createChunkedSecureStorage } from '@/lib/auth/secure-storage';

vi.mock('@/lib/logger', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), captureException: vi.fn() },
}));

afterEach(() => {
  vi.unstubAllGlobals();
});

it('removes the native persisted session despite a resolved logout error, including after restart', async () => {
  const storage = createChunkedSecureStorage();
  const key = 'sign-out-regression-auth';
  await storage.setItem(key, JSON.stringify({
    access_token: 'test-token', refresh_token: 'test-refresh', token_type: 'bearer',
    expires_at: Math.floor(Date.now() / 1000) + 3600,
    user: { id: 'review-user', app_metadata: {}, user_metadata: { padding: 'x'.repeat(2500) } },
  }));
  const fetch = vi.fn().mockResolvedValue(new Response(JSON.stringify({ message: 'Unavailable' }), {
    status: 503, headers: { 'Content-Type': 'application/json' },
  }));
  vi.stubGlobal('fetch', fetch);
  const options = { auth: { storage, storageKey: key, persistSession: true, autoRefreshToken: false, detectSessionInUrl: false } };
  const client = createClient('https://sign-out-test.supabase.co', 'test-anon', options);
  await client.auth.initialize();
  expect((await client.auth.getSession()).data.session?.user.id).toBe('review-user');
  const result = await client.auth.signOut();
  expect(result.error).not.toBeNull();
  expect(fetch).toHaveBeenCalledOnce();
  expect(await storage.getItem(key)).toBeNull();
  expect((await client.auth.getSession()).data.session).toBeNull();
  const restarted = createClient('https://sign-out-test.supabase.co', 'test-anon', options);
  await restarted.auth.initialize();
  expect((await restarted.auth.getSession()).data.session).toBeNull();
  await client.auth.stopAutoRefresh();
  await restarted.auth.stopAutoRefresh();
});
