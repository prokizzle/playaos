import Constants from 'expo-constants';
import * as Device from 'expo-device';
import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';
import { logger } from '@/lib/logger';
import { supabase } from '@/lib/supabase';

function isPermissionGranted(permissions: Notifications.NotificationPermissionsStatus): boolean {
  // On iOS, only a full AUTHORIZED status reliably permits fetching a push token.
  // PROVISIONAL/EPHEMERAL report `granted: true` but iOS still rejects remote
  // notification registration with "Notifications are not allowed for this application".
  const iosStatus = permissions.ios?.status;
  if (typeof iosStatus === 'number') {
    return iosStatus === Notifications.IosAuthorizationStatus.AUTHORIZED;
  }

  const permissionLike = permissions as Notifications.NotificationPermissionsStatus & {
    status?: string;
    granted?: boolean;
  };

  if (typeof permissionLike.granted === 'boolean') {
    return permissionLike.granted;
  }

  if (typeof permissionLike.status === 'string') {
    return permissionLike.status === 'granted';
  }

  return false;
}

/** Configure notification handling behavior */
Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: true,
    shouldSetBadge: true,
  }),
});

/** Register for push notifications and return the Expo push token. */
export async function registerForPushNotifications(): Promise<string | null> {
  if (!Device.isDevice) {
    logger.info('Push notifications skipped on simulator');
    return null;
  }

  const existingPermissions = await Notifications.getPermissionsAsync();
  let hasPermission = isPermissionGranted(existingPermissions);

  if (!hasPermission) {
    const requestedPermissions = await Notifications.requestPermissionsAsync();
    hasPermission = isPermissionGranted(requestedPermissions);
  }

  if (!hasPermission) {
    logger.info('Push notification permission denied');
    return null;
  }

  // Android needs a notification channel
  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync('default', {
      name: 'Default',
      importance: Notifications.AndroidImportance.MAX,
    });
  }

  const projectId = Constants.expoConfig?.extra?.eas?.projectId ?? Constants.easConfig?.projectId;

  if (!projectId) {
    logger.warn('EAS projectId missing; Expo push token may be unreliable');
  }

  try {
    const tokenData = projectId
      ? await Notifications.getExpoPushTokenAsync({ projectId })
      : await Notifications.getExpoPushTokenAsync();
    return tokenData.data;
  } catch (e) {
    // Token registration is best-effort and must never break sign-in, so we
    // always return null. But distinguish the expected case from unexpected
    // ones: iOS rejecting registration ("not allowed", e.g. provisional/
    // restricted authorization) is a quiet no-op; anything else (network,
    // config) is surfaced at warn so it stays visible in monitoring.
    const message = e instanceof Error ? e.message : String(e);
    if (message.toLowerCase().includes('not allowed')) {
      logger.info('Expo push token unavailable; notifications not allowed', { message });
    } else {
      logger.warn('Expo push token registration failed', { message });
    }
    return null;
  }
}

let pushSessionUserId: string | null = null;
let pushRegistrationRevision = 0;
let pushRegistrationBlocked = false;
let pushWriteQueue: Promise<void> = Promise.resolve();

/** Only a changed authenticated identity (including signed-out) starts a new cycle. */
export function setPushTokenSession(userId: string | null): void {
  if (pushSessionUserId === userId) return;
  pushSessionUserId = userId;
  pushRegistrationRevision++;
  pushRegistrationBlocked = false;
}

function queuePushWrite(write: () => Promise<void>): Promise<void> {
  const pending = pushWriteQueue.then(write);
  pushWriteQueue = pending.then(
    () => undefined,
    () => undefined,
  );
  return pending;
}

/** Sync push token to the profiles table. Call after sign-in. */
export async function syncPushToken(userId: string) {
  const revision = pushRegistrationRevision;
  const isCurrent = () =>
    !pushRegistrationBlocked &&
    pushSessionUserId === userId &&
    revision === pushRegistrationRevision;
  if (!isCurrent()) return;
  try {
    const token = await registerForPushNotifications();
    if (!token || !isCurrent()) return;
    await queuePushWrite(async () => {
      if (!isCurrent()) return;
      const { error } = await supabase
        .from('profiles')
        .update({ expo_push_token: token })
        .eq('id', userId);
      if (error) throw error;
      logger.info('Push token synced', { userId });
    });
  } catch (e) {
    logger.captureException(e, { context: 'sync-push-token', userId });
  }
}

/** Cancel pending acquisition, drain in-flight writes, then clear while authenticated. */
export async function clearPushToken(userId: string) {
  pushRegistrationBlocked = true;
  pushRegistrationRevision++;
  try {
    await queuePushWrite(async () => {
      const { error } = await supabase
        .from('profiles')
        .update({ expo_push_token: null })
        .eq('id', userId);
      if (error) throw error;
    });
  } catch (e) {
    logger.captureException(e, { context: 'clear-push-token' });
  }
}

/** Clear badge count. */
export async function clearBadgeCount() {
  try {
    await Notifications.setBadgeCountAsync(0);
    await Notifications.dismissAllNotificationsAsync();
  } catch (e) {
    logger.captureException(e, { context: 'clear-badge-count' });
  }
}
