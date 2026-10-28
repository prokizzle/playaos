import { describe, it, expect, vi, beforeEach } from 'vitest';
import * as Notifications from 'expo-notifications';
import * as Device from 'expo-device';
import { Platform } from 'react-native';
import { waitFor } from '@testing-library/react';

const { pushUpdate } = vi.hoisted(() => ({ pushUpdate: vi.fn() }));

const constantsTestState = vi.hoisted(() => ({
  expoExtraProjectId: 'test-project-id' as string | undefined,
  easConfigProjectId: undefined as string | undefined,
}));

vi.mock('expo-constants', () => ({
  default: {
    get expoConfig() {
      return constantsTestState.expoExtraProjectId
        ? { extra: { eas: { projectId: constantsTestState.expoExtraProjectId } } }
        : {};
    },
    get easConfig() {
      return constantsTestState.easConfigProjectId
        ? { projectId: constantsTestState.easConfigProjectId }
        : undefined;
    },
  },
}));

vi.mock('expo-notifications', () => ({
  setNotificationHandler: vi.fn(),
  getPermissionsAsync: vi.fn(),
  requestPermissionsAsync: vi.fn(),
  getExpoPushTokenAsync: vi.fn(),
  setNotificationChannelAsync: vi.fn(),
  setBadgeCountAsync: vi.fn(),
  dismissAllNotificationsAsync: vi.fn(),
  AndroidImportance: { MAX: 5 },
  IosAuthorizationStatus: {
    NOT_DETERMINED: 0,
    DENIED: 1,
    AUTHORIZED: 2,
    PROVISIONAL: 3,
    EPHEMERAL: 4,
  }
}));

vi.mock('expo-device', () => ({
  isDevice: true
}));

vi.mock('react-native', () => ({
  Platform: { OS: 'ios' }
}));

vi.mock('@/lib/supabase', () => ({
  supabase: {
    from: vi.fn(() => ({
      update: vi.fn((values: { expo_push_token: string | null }) => ({
        eq: vi.fn((_column: string, userId: string) => pushUpdate(values, userId))
      }))
    }))
  }
}));

vi.mock('@/lib/logger', () => ({
  logger: {
    warn: vi.fn(),
    info: vi.fn(),
    captureException: vi.fn()
  }
}));

import {
  registerForPushNotifications,
  setPushTokenSession,
  syncPushToken,
  clearPushToken,
  clearBadgeCount
} from '../../lib/push-notifications';
import { logger } from '@/lib/logger';
import { supabase } from '@/lib/supabase';

describe('push-notifications', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    pushUpdate.mockReset().mockResolvedValue({ error: null });
    setPushTokenSession(null);
    setPushTokenSession('user1');
    constantsTestState.expoExtraProjectId = 'test-project-id';
    constantsTestState.easConfigProjectId = undefined;
    Object.defineProperty(Device, 'isDevice', { value: true, writable: true });
    Platform.OS = 'ios';
  });

  describe('registerForPushNotifications', () => {
    it('returns null if not on a physical device', async () => {
      Object.defineProperty(Device, 'isDevice', { value: false });
      const result = await registerForPushNotifications();
      expect(result).toBeNull();
      expect(logger.info).toHaveBeenCalledWith('Push notifications skipped on simulator');
    });

    it('requests permissions if not granted and returns token', async () => {
      vi.mocked(Notifications.getPermissionsAsync).mockResolvedValue({ status: 'undetermined' } as any);
      vi.mocked(Notifications.requestPermissionsAsync).mockResolvedValue({ status: 'granted' } as any);
      vi.mocked(Notifications.getExpoPushTokenAsync).mockResolvedValue({ data: 'token123' } as any);

      const result = await registerForPushNotifications();

      expect(Notifications.requestPermissionsAsync).toHaveBeenCalled();
      expect(Notifications.getExpoPushTokenAsync).toHaveBeenCalledWith({
        projectId: 'test-project-id',
      });
      expect(result).toBe('token123');
    });

    it('returns null if permissions are denied', async () => {
      vi.mocked(Notifications.getPermissionsAsync).mockResolvedValue({ status: 'denied' } as any);
      vi.mocked(Notifications.requestPermissionsAsync).mockResolvedValue({ status: 'denied' } as any);

      const result = await registerForPushNotifications();

      expect(result).toBeNull();
      expect(logger.info).toHaveBeenCalledWith('Push notification permission denied');
    });

    it('sets Android channel if platform is android', async () => {
      Platform.OS = 'android';
      vi.mocked(Notifications.getPermissionsAsync).mockResolvedValue({ status: 'granted' } as any);
      vi.mocked(Notifications.getExpoPushTokenAsync).mockResolvedValue({ data: 'token123' } as any);

      await registerForPushNotifications();

      expect(Notifications.setNotificationChannelAsync).toHaveBeenCalled();
      expect(Notifications.getExpoPushTokenAsync).toHaveBeenCalledWith({
        projectId: 'test-project-id',
      });
    });

    it('accepts boolean granted permission shape', async () => {
      vi.mocked(Notifications.getPermissionsAsync).mockResolvedValue({ granted: true } as any);
      vi.mocked(Notifications.getExpoPushTokenAsync).mockResolvedValue({ data: 'token123' } as any);

      const result = await registerForPushNotifications();

      expect(Notifications.requestPermissionsAsync).not.toHaveBeenCalled();
      expect(Notifications.getExpoPushTokenAsync).toHaveBeenCalledWith({
        projectId: 'test-project-id',
      });
      expect(result).toBe('token123');
    });

    it('accepts iOS authorization status shape when status is non-string', async () => {
      vi.mocked(Notifications.getPermissionsAsync).mockResolvedValue({
        status: 2,
        ios: { status: Notifications.IosAuthorizationStatus.AUTHORIZED }
      } as any);
      vi.mocked(Notifications.getExpoPushTokenAsync).mockResolvedValue({ data: 'token123' } as any);

      const result = await registerForPushNotifications();

      expect(Notifications.requestPermissionsAsync).not.toHaveBeenCalled();
      expect(Notifications.getExpoPushTokenAsync).toHaveBeenCalledWith({
        projectId: 'test-project-id',
      });
      expect(result).toBe('token123');
    });

    it('returns null when iOS authorization is PROVISIONAL (not full AUTHORIZED)', async () => {
      // WAFFLECAMP-MOBILE-24: provisional/ephemeral report granted but iOS still
      // rejects remote registration, so they must not count as granted.
      vi.mocked(Notifications.getPermissionsAsync).mockResolvedValue({
        status: 2,
        ios: { status: Notifications.IosAuthorizationStatus.PROVISIONAL },
      } as any);
      vi.mocked(Notifications.requestPermissionsAsync).mockResolvedValue({
        status: 2,
        ios: { status: Notifications.IosAuthorizationStatus.PROVISIONAL },
      } as any);

      const result = await registerForPushNotifications();

      expect(result).toBeNull();
      expect(Notifications.getExpoPushTokenAsync).not.toHaveBeenCalled();
    });

    it('returns null when token registration is rejected by iOS', async () => {
      vi.mocked(Notifications.getPermissionsAsync).mockResolvedValue({ status: 'granted' } as any);
      vi.mocked(Notifications.getExpoPushTokenAsync).mockRejectedValue(
        new Error('Notifications are not allowed for this application'),
      );

      const result = await registerForPushNotifications();

      expect(result).toBeNull();
      expect(logger.info).toHaveBeenCalledWith(
        'Expo push token unavailable; notifications not allowed',
        expect.objectContaining({ message: expect.any(String) }),
      );
    });

    it('logs at warn (not info) when token registration fails for an unexpected reason', async () => {
      vi.mocked(Notifications.getPermissionsAsync).mockResolvedValue({ status: 'granted' } as any);
      vi.mocked(Notifications.getExpoPushTokenAsync).mockRejectedValue(
        new Error('Network request failed'),
      );

      const result = await registerForPushNotifications();

      expect(result).toBeNull();
      expect(logger.warn).toHaveBeenCalledWith(
        'Expo push token registration failed',
        expect.objectContaining({ message: 'Network request failed' }),
      );
    });

    it('requests token without projectId when EAS config is missing', async () => {
      constantsTestState.expoExtraProjectId = undefined;
      constantsTestState.easConfigProjectId = undefined;
      vi.mocked(Notifications.getPermissionsAsync).mockResolvedValue({ status: 'granted' } as any);
      vi.mocked(Notifications.getExpoPushTokenAsync).mockResolvedValue({ data: 'token123' } as any);

      const result = await registerForPushNotifications();

      expect(logger.warn).toHaveBeenCalledWith(
        'EAS projectId missing; Expo push token may be unreliable',
      );
      expect(Notifications.getExpoPushTokenAsync).toHaveBeenCalledWith();
      expect(result).toBe('token123');
    });

    it('uses easConfig.projectId when expo extra eas id is absent', async () => {
      constantsTestState.expoExtraProjectId = undefined;
      constantsTestState.easConfigProjectId = 'from-eas-config';
      vi.mocked(Notifications.getPermissionsAsync).mockResolvedValue({ status: 'granted' } as any);
      vi.mocked(Notifications.getExpoPushTokenAsync).mockResolvedValue({ data: 'token123' } as any);

      await registerForPushNotifications();

      expect(logger.warn).not.toHaveBeenCalledWith(
        'EAS projectId missing; Expo push token may be unreliable',
      );
      expect(Notifications.getExpoPushTokenAsync).toHaveBeenCalledWith({
        projectId: 'from-eas-config',
      });
    });
  });

  describe('syncPushToken', () => {
    it('syncs token to database', async () => {
      vi.mocked(Notifications.getPermissionsAsync).mockResolvedValue({ status: 'granted' } as any);
      vi.mocked(Notifications.getExpoPushTokenAsync).mockResolvedValue({ data: 'token123' } as any);

      await syncPushToken('user1');

      expect(Notifications.getExpoPushTokenAsync).toHaveBeenCalledWith({
        projectId: 'test-project-id',
      });
      expect(supabase.from).toHaveBeenCalledWith('profiles');
    });

    it('handles errors', async () => {
      vi.mocked(Notifications.getPermissionsAsync).mockResolvedValue({ status: 'granted' } as any);
      vi.mocked(Notifications.getExpoPushTokenAsync).mockResolvedValue({ data: 'token123' } as any);
      
      const error = new Error('db error');
      vi.mocked(supabase.from).mockReturnValueOnce({
        update: () => ({ eq: () => Promise.resolve({ error }) })
      } as any);

      await syncPushToken('user1');

      expect(logger.captureException).toHaveBeenCalledWith(error, { context: 'sync-push-token', userId: 'user1' });
    });
  });

  describe('clearPushToken', () => {
    it('clears token from database', async () => {
      await clearPushToken('user1');
      expect(supabase.from).toHaveBeenCalledWith('profiles');
    });

    it('handles errors', async () => {
      const error = new Error('db error');
      vi.mocked(supabase.from).mockReturnValueOnce({
        update: () => ({ eq: () => Promise.resolve({ error }) })
      } as any);

      await clearPushToken('user1');
      expect(logger.captureException).toHaveBeenCalledWith(error, { context: 'clear-push-token' });
    });
  });

  describe('clearBadgeCount', () => {
    it('clears badge and dismisses notifications', async () => {
      await clearBadgeCount();
      expect(Notifications.setBadgeCountAsync).toHaveBeenCalledWith(0);
      expect(Notifications.dismissAllNotificationsAsync).toHaveBeenCalled();
    });

    it('handles errors', async () => {
      const error = new Error('expo error');
      vi.mocked(Notifications.setBadgeCountAsync).mockRejectedValueOnce(error);

      await clearBadgeCount();
      expect(logger.captureException).toHaveBeenCalledWith(error, { context: 'clear-badge-count' });
    });
  });
  describe('registration and logout races', () => {
    beforeEach(() => {
      vi.mocked(Notifications.getPermissionsAsync).mockResolvedValue({ status: 'granted' } as Notifications.NotificationPermissionsStatus);
      vi.mocked(Notifications.getExpoPushTokenAsync).mockResolvedValue({ type: 'expo', data: 'current-token' });
    });

    it('cancels delayed token acquisition without blocking logout', async () => {
      const token = Promise.withResolvers<{ type: 'expo'; data: string }>();
      vi.mocked(Notifications.getExpoPushTokenAsync).mockReturnValueOnce(token.promise);
      const registering = syncPushToken('user1');
      await waitFor(() => expect(Notifications.getExpoPushTokenAsync).toHaveBeenCalled());
      await clearPushToken('user1');
      token.resolve({ type: 'expo', data: 'late-token' });
      await registering;
      expect(pushUpdate.mock.calls).toEqual([[{ expo_push_token: null }, 'user1']]);
    });

    it('does not let a pending permission prompt hold logout open or restore the token', async () => {
      const permission = Promise.withResolvers<Notifications.NotificationPermissionsStatus>();
      vi.mocked(Notifications.getPermissionsAsync).mockReturnValueOnce(permission.promise);
      const registering = syncPushToken('user1');
      await clearPushToken('user1');
      permission.resolve({ status: 'granted' } as Notifications.NotificationPermissionsStatus);
      await registering;
      expect(pushUpdate.mock.calls).toEqual([[{ expo_push_token: null }, 'user1']]);
    });

    it('drains an in-flight server write before the final token clear', async () => {
      const pendingWrite = Promise.withResolvers<void>();
      let savedToken: string | null = null;
      pushUpdate.mockImplementation(async (values: { expo_push_token: string | null }) => {
        if (values.expo_push_token) await pendingWrite.promise;
        savedToken = values.expo_push_token;
        return { error: null };
      });
      const registering = syncPushToken('user1');
      await waitFor(() => expect(pushUpdate).toHaveBeenCalledOnce());
      const clearing = clearPushToken('user1');
      const writesBeforeRelease = pushUpdate.mock.calls.length;
      pendingWrite.resolve();
      await Promise.all([registering, clearing]);
      expect(writesBeforeRelease).toBe(1);
      expect(savedToken).toBeNull();
      expect(pushUpdate).toHaveBeenLastCalledWith({ expo_push_token: null }, 'user1');
    });

    it('blocks refreshed-session registration until an actual new sign-in cycle', async () => {
      await clearPushToken('user1');
      setPushTokenSession('user1');
      await syncPushToken('user1');
      expect(Notifications.getExpoPushTokenAsync).not.toHaveBeenCalled();
      setPushTokenSession(null);
      setPushTokenSession('user1');
      await syncPushToken('user1');
      expect(pushUpdate).toHaveBeenLastCalledWith({ expo_push_token: 'current-token' }, 'user1');
    });

    it('rejects an old account token after an identity change', async () => {
      const token = Promise.withResolvers<{ type: 'expo'; data: string }>();
      vi.mocked(Notifications.getExpoPushTokenAsync).mockReturnValueOnce(token.promise);
      const registering = syncPushToken('user1');
      await waitFor(() => expect(Notifications.getExpoPushTokenAsync).toHaveBeenCalled());
      setPushTokenSession('user2');
      await syncPushToken('user2');
      token.resolve({ type: 'expo', data: 'old-account-token' });
      await registering;
      expect(pushUpdate.mock.calls).toEqual([[{ expo_push_token: 'current-token' }, 'user2']]);
    });

    it('does not wedge cleanup after a registration write fails', async () => {
      pushUpdate.mockResolvedValueOnce({ error: new Error('Registration failed') });
      await syncPushToken('user1');
      await clearPushToken('user1');
      expect(pushUpdate).toHaveBeenLastCalledWith({ expo_push_token: null }, 'user1');
    });
  });

});
