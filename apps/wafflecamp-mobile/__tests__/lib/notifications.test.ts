import { describe, it, expect, vi, beforeEach } from 'vitest';

const invalidateInboxMock = vi.hoisted(() => vi.fn());
vi.mock('@/lib/query-client', () => ({ queryClient: { invalidateQueries: invalidateInboxMock } }));

const mockAddNotificationReceivedListener = vi.fn();
const mockAddNotificationResponseReceivedListener = vi.fn();

vi.mock('expo-notifications', () => ({
  addNotificationReceivedListener: (...args: unknown[]) =>
    mockAddNotificationReceivedListener(...args),
  addNotificationResponseReceivedListener: (...args: unknown[]) =>
    mockAddNotificationResponseReceivedListener(...args),
  setBadgeCountAsync: vi.fn(),
  dismissAllNotificationsAsync: vi.fn(),
  setNotificationHandler: vi.fn(),
  getPermissionsAsync: vi.fn(),
  requestPermissionsAsync: vi.fn(),
  getExpoPushTokenAsync: vi.fn(),
  setNotificationChannelAsync: vi.fn(),
  AndroidImportance: { MAX: 5 },
}));

vi.mock('@/lib/logger', () => ({
  logger: {
    warn: vi.fn(),
    info: vi.fn(),
    error: vi.fn(),
    captureException: vi.fn(),
  },
}));

vi.mock('@/stores/toast-store', () => ({
  useToastStore: {
    getState: () => ({
      showToast: (...args: unknown[]) => _mockShowToast(...args),
    }),
  },
}));

vi.mock('expo-router', () => ({
  router: {
    push: (...args: unknown[]) => _mockRouterPush(...args),
  },
}));

vi.mock('@/lib/supabase', () => ({
  supabase: {
    from: vi.fn(() => ({
      update: vi.fn(() => ({
        eq: vi.fn().mockResolvedValue({ error: null }),
      })),
    })),
  },
}));

vi.mock('expo-device', () => ({
  isDevice: true,
}));

const _mockOpenUrl = vi.fn().mockResolvedValue(undefined);
vi.mock('@/lib/browser', () => ({
  openUrl: (...args: unknown[]) => _mockOpenUrl(...args),
}));

// These are assigned after hoisting, so the factories above can reference them
let _mockShowToast = vi.fn();
let _mockRouterPush = vi.fn();

import { CATEGORY_ROUTES, registerNotificationHandlers, clearBadgeCount } from '@/lib/notifications';
import { logger } from '@/lib/logger';
import { CATEGORY_ROUTES as SHARED_ROUTES } from '@/lib/notification-routes';
import * as Notifications from 'expo-notifications';

describe('notifications', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    _mockShowToast = vi.fn();
    _mockRouterPush = vi.fn();
  });

  it('exports the platform-neutral inbox route map', () => {
    expect(CATEGORY_ROUTES).toBe(SHARED_ROUTES);
  });

  describe('registerNotificationHandlers', () => {
    it('registers foreground and tap listeners', () => {
      registerNotificationHandlers();
      expect(mockAddNotificationReceivedListener).toHaveBeenCalledWith(expect.any(Function));
      expect(mockAddNotificationResponseReceivedListener).toHaveBeenCalledWith(
        expect.any(Function),
      );
    });

    it('foreground handler shows toast when body exists', () => {
      registerNotificationHandlers();

      const foregroundHandler = mockAddNotificationReceivedListener.mock.calls[0][0] as (
        n: any,
      ) => void;

      foregroundHandler({
        request: { content: { body: 'New notification!' } },
      });

      expect(_mockShowToast).toHaveBeenCalledWith('info', 'New notification!');
      expect(invalidateInboxMock).toHaveBeenCalledWith({ queryKey: ['inbox-api-v1'] });
    });

    it('foreground handler does not show toast when no body', () => {
      registerNotificationHandlers();

      const foregroundHandler = mockAddNotificationReceivedListener.mock.calls[0][0] as (
        n: any,
      ) => void;

      foregroundHandler({
        request: { content: { body: null } },
      });

      expect(_mockShowToast).not.toHaveBeenCalled();
    });

    it('tap handler navigates to correct route for known category', () => {
      registerNotificationHandlers();

      const tapHandler = mockAddNotificationResponseReceivedListener.mock.calls[0][0] as (
        r: any,
      ) => void;

      tapHandler({
        notification: {
          request: { content: { data: { category: 'application_approved' } } },
        },
      });

      expect(_mockRouterPush).toHaveBeenCalledWith('/(applicant)/status');
      expect(invalidateInboxMock).toHaveBeenCalledWith({ queryKey: ['inbox-api-v1'] });
    });

    it('tap handler navigates to shifts for shift categories', () => {
      registerNotificationHandlers();

      const tapHandler = mockAddNotificationResponseReceivedListener.mock.calls[0][0] as (
        r: any,
      ) => void;

      tapHandler({
        notification: {
          request: { content: { data: { category: 'shift_reminder' } } },
        },
      });

      expect(_mockRouterPush).toHaveBeenCalledWith('/(member)/index');
    });

    it('tap handler opens web portal for admin notification categories', () => {
      registerNotificationHandlers();

      const tapHandler = mockAddNotificationResponseReceivedListener.mock.calls[0][0] as (
        r: any,
      ) => void;

      tapHandler({
        notification: {
          request: { content: { data: { category: 'new_applicant_notification' } } },
        },
      });

      expect(_mockRouterPush).not.toHaveBeenCalled();
      expect(_mockOpenUrl).toHaveBeenCalledWith(
        expect.stringContaining('/admin/applications'),
      );
    });

    it('tap handler warns when category is missing', () => {
      registerNotificationHandlers();

      const tapHandler = mockAddNotificationResponseReceivedListener.mock.calls[0][0] as (
        r: any,
      ) => void;

      tapHandler({
        notification: {
          request: { content: { data: {} } },
        },
      });

      expect(logger.warn).toHaveBeenCalledWith('Notification tap missing category', {
        data: {},
      });
      expect(_mockRouterPush).not.toHaveBeenCalled();
    });

    it('tap handler warns when category is unknown', () => {
      registerNotificationHandlers();

      const tapHandler = mockAddNotificationResponseReceivedListener.mock.calls[0][0] as (
        r: any,
      ) => void;

      tapHandler({
        notification: {
          request: { content: { data: { category: 'unknown_category' } } },
        },
      });

      expect(logger.warn).toHaveBeenCalledWith('Unknown notification category', {
        category: 'unknown_category',
      });
      expect(_mockRouterPush).not.toHaveBeenCalled();
    });

    it('tap handler handles undefined data', () => {
      registerNotificationHandlers();

      const tapHandler = mockAddNotificationResponseReceivedListener.mock.calls[0][0] as (
        r: any,
      ) => void;

      tapHandler({
        notification: {
          request: { content: { data: undefined } },
        },
      });

      expect(logger.warn).toHaveBeenCalledWith('Notification tap missing category', {
        data: undefined,
      });
    });
  });

  describe('clearBadgeCount', () => {
    it('calls setBadgeCountAsync and dismissAllNotificationsAsync', async () => {
      await clearBadgeCount();
      expect(Notifications.setBadgeCountAsync).toHaveBeenCalledWith(0);
      expect(Notifications.dismissAllNotificationsAsync).toHaveBeenCalled();
    });

    it('catches and logs exceptions', async () => {
      const err = new Error('badge error');
      vi.mocked(Notifications.setBadgeCountAsync).mockRejectedValueOnce(err);
      await clearBadgeCount();
      expect(logger.captureException).toHaveBeenCalledWith(err, {
        context: 'clear-badge-count',
      });
    });
  });
});
