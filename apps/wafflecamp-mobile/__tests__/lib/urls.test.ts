import { afterEach, expect, it, vi } from 'vitest';

afterEach(() => vi.unstubAllEnvs());

it('uses the configured member website for account deletion without duplicating slashes', async () => {
  vi.resetModules();
  vi.stubEnv('EXPO_PUBLIC_MEMBER_WEB_BASE_URL', 'https://members.example.com/');
  vi.stubEnv('EXPO_PUBLIC_ADMIN_BASE_URL', 'https://admin.example.com');
  const { URLS } = await import('@/lib/urls');
  expect(URLS.memberDeleteAccount).toBe('https://members.example.com/delete-account');
});

it('defaults account deletion to the existing member app origin', async () => {
  vi.resetModules();
  vi.stubEnv('EXPO_PUBLIC_MEMBER_WEB_BASE_URL', '');
  const { URLS } = await import('@/lib/urls');
  expect(URLS.memberDeleteAccount).toBe('https://app.wafflecamp.com/delete-account');
});
