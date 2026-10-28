import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ErrorEvent, ReactNativeOptions } from '@sentry/react-native';

const { initMock, supabaseIntegrationMock } = vi.hoisted(() => ({
  initMock: vi.fn<(options: ReactNativeOptions) => void>(),
  supabaseIntegrationMock: vi.fn(() => ({ name: 'supabase' })),
}));

vi.mock('@sentry/react-native', () => ({
  init: initMock,
}));

vi.mock('@supabase/sentry-js-integration', () => ({
  supabaseIntegration: supabaseIntegrationMock,
}));

import { initSentry } from '@/lib/sentry';

afterEach(() => vi.unstubAllEnvs());

describe('initSentry', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.unstubAllEnvs();
  });

  it('initializes disabled when no DSN is configured', () => {
    vi.stubEnv('EXPO_PUBLIC_SENTRY_DSN', '');

    initSentry();

    expect(initMock).toHaveBeenCalledWith({ enabled: false });
    expect(supabaseIntegrationMock).not.toHaveBeenCalled();
  });

  it('initializes reporting and integrations when a DSN is configured', () => {
    vi.stubEnv('EXPO_PUBLIC_SENTRY_DSN', 'https://public@example.ingest.sentry.io/1');

    initSentry();

    expect(initMock).toHaveBeenCalledWith(
      expect.objectContaining({
        dsn: 'https://public@example.ingest.sentry.io/1',
        enabled: true,
        sendDefaultPii: false,
        attachScreenshot: false,
        attachViewHierarchy: false,
        enableLogs: false,
        tracesSampleRate: 0,
        integrations: [{ name: 'supabase' }],
      }),
    );
  });

  it('removes form data, email, credentials and query strings before transport', async () => {
    vi.stubEnv('EXPO_PUBLIC_SENTRY_DSN', 'https://public@example.ingest.sentry.io/1');
    initSentry();
    const beforeSend = initMock.mock.calls[0][0].beforeSend;
    if (!beforeSend) throw new Error('Missing privacy policy');
    const event: ErrorEvent = {
      type: undefined,
      exception: { values: [{ type: 'Error', value: 'Checkout failed' }] },
      user: { id: 'user-id', email: 'private@example.com', username: 'private-name' },
      extra: { context: 'profile-save', password: 'private-password', originalError: { email: 'private@example.com' } },
      breadcrumbs: [{ category: 'console', message: 'private-otp', data: { password: 'private-password' }, timestamp: 1 }],
      request: {
        method: 'POST',
        url: 'https://private-user:private-password@example.com/verify?code=private-code#private-token',
        headers: { Authorization: 'Bearer private-token' },
        cookies: { session: 'private-session' },
        data: { password: 'private-password' },
      },
    };
    const result = await beforeSend(event, {});
    expect(result).toMatchObject({
      user: { id: 'user-id' },
      extra: { context: 'profile-save' },
      request: { method: 'POST', url: 'https://example.com/verify' },
      exception: { values: [{ type: 'Error', value: 'Checkout failed' }] },
    });
    expect(JSON.stringify(result)).not.toContain('private-');
    expect(JSON.stringify(result)).not.toContain('private@');
    expect(supabaseIntegrationMock).toHaveBeenCalledWith(expect.anything(), expect.anything(), {
      tracing: false, breadcrumbs: false, errors: true,
    });
  });

  it('drops arbitrary context values and email-only identity while preserving faults', async () => {
    vi.stubEnv('EXPO_PUBLIC_SENTRY_DSN', 'https://public@example.ingest.sentry.io/1');
    initSentry();
    const beforeSend = initMock.mock.calls[0][0].beforeSend;
    if (!beforeSend) throw new Error('Missing privacy policy');
    const result = await beforeSend({
      type: undefined,
      message: 'Unexpected failure',
      user: { email: 'private@example.com' },
      extra: { context: 'private@example.com' },
    }, {});
    expect(result).toMatchObject({ message: 'Unexpected failure' });
    expect(result?.user).toBeUndefined();
    expect(result?.extra).toBeUndefined();
    expect(await beforeSend({ type: undefined, message: 'Missing or invalid authorization header' }, {})).toBeNull();
  });

  it('keeps breadcrumb timing without collecting text or structured payloads', () => {
    vi.stubEnv('EXPO_PUBLIC_SENTRY_DSN', 'https://public@example.ingest.sentry.io/1');
    initSentry();
    const beforeBreadcrumb = initMock.mock.calls[0][0].beforeBreadcrumb;
    if (!beforeBreadcrumb) throw new Error('Missing breadcrumb privacy policy');
    expect(beforeBreadcrumb({ category: 'app', level: 'warning', timestamp: 1,
      message: 'private-email@example.com', data: { token: 'private-token' } }, {}))
      .toEqual({ category: 'app', level: 'warning', timestamp: 1, type: undefined });
  });
});

it.each(['ApiRequestContextError', 'OfflineReplayContextError'])('does not report expected account-transition guard %s as a fault', async (type) => {
  vi.stubEnv('EXPO_PUBLIC_SENTRY_DSN', 'https://public@example.ingest.sentry.io/1');
  initMock.mockClear();
  initSentry();
  const beforeSend = initMock.mock.calls[0][0].beforeSend;
  if (!beforeSend) throw new Error('Missing policy');
  expect(await beforeSend({ type: undefined, exception: { values: [{ type, value: 'Account changed' }] } }, {})).toBeNull();
  expect(await beforeSend({ type: undefined, exception: { values: [{ type: 'Error', value: 'Unexpected account failure' }] } }, {})).not.toBeNull();
});
