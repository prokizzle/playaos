import { afterEach, expect, it, vi } from 'vitest';

afterEach(() => { vi.unstubAllEnvs(); vi.resetModules(); });

it('does not send member dues to a configured admin-only host', async () => {
  vi.stubEnv('EXPO_PUBLIC_ADMIN_BASE_URL', 'https://admin.example');
  vi.stubEnv('EXPO_PUBLIC_MEMBER_WEB_BASE_URL', '');
  vi.resetModules();
  const { URLS } = await import('@/lib/urls');
  expect(URLS.adminBase).toBe('https://admin.example');
  expect(URLS.memberPayDues).toBe('https://app.wafflecamp.com/member/pay-dues');
});

it('supports a separate member web origin without duplicate slashes', async () => {
  vi.stubEnv('EXPO_PUBLIC_ADMIN_BASE_URL', 'https://admin.example');
  vi.stubEnv('EXPO_PUBLIC_MEMBER_WEB_BASE_URL', 'https://members.example/');
  vi.resetModules();
  const { URLS } = await import('@/lib/urls');
  expect(URLS.memberPayDues).toBe('https://members.example/member/pay-dues');
});
