import { afterEach, expect, it, vi } from 'vitest';

// A web import must not initialize the native notification bridge, Supabase,
// or its handler dependencies merely to render inbox destinations.
vi.mock('expo-notifications', () => {
  throw new Error('Native notifications loaded on web');
});
vi.mock('@/lib/supabase', () => {
  throw new Error('Supabase loaded by the web notification shim');
});

afterEach(() => vi.unstubAllEnvs());

it('exports usable inbox routes on web without loading native notification handlers', async () => {
  vi.resetModules();
  vi.stubEnv('EXPO_PUBLIC_ADMIN_BASE_URL', 'https://admin.example.com');
  const web = await import('@/lib/notifications.web');
  const shared = await import('@/lib/notification-routes');
  expect(web.CATEGORY_ROUTES).toBe(shared.CATEGORY_ROUTES);
  expect(web.CATEGORY_ROUTES.application_approved).toBe('/(applicant)/status');
  expect(web.CATEGORY_ROUTES.payment_reminder).toBe('/(member)/payments');
  expect(web.CATEGORY_ROUTES.new_applicant_notification).toBe('https://admin.example.com/admin/applications');
  expect(web.CATEGORY_ROUTES.unknown_category).toBeUndefined();
  expect(() => web.registerNotificationHandlers()).not.toThrow();
  await expect(web.clearBadgeCount()).resolves.toBeUndefined();
});
