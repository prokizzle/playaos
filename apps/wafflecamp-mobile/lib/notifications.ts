import * as Notifications from 'expo-notifications';
import { type Href, router } from 'expo-router';
import { openUrl } from '@/lib/browser';
import { logger } from '@/lib/logger';
import { CATEGORY_ROUTES } from '@/lib/notification-routes';
import { queryClient } from '@/lib/query-client';
import { queryKeys } from '@/lib/query-keys';
import { useToastStore } from '@/stores/toast-store';

export { CATEGORY_ROUTES } from './notification-routes';

/** Register notification event handlers. Call once at app startup. */
export function registerNotificationHandlers() {
  // Foreground: show toast
  Notifications.addNotificationReceivedListener((notification) => {
    const body = notification.request.content.body;
    if (body) {
      useToastStore.getState().showToast('info', body);
    }
    queryClient.invalidateQueries({ queryKey: queryKeys.inboxApiAll() });
  });

  // Tap: deep link
  Notifications.addNotificationResponseReceivedListener((response) => {
    queryClient.invalidateQueries({ queryKey: queryKeys.inboxApiAll() });
    const data = response.notification.request.content.data as { category?: string } | undefined;
    const category = data?.category;

    if (!category) {
      logger.warn('Notification tap missing category', { data });
      return;
    }

    const route = CATEGORY_ROUTES[category];
    if (route) {
      if (route.startsWith('http')) {
        openUrl(route).catch((err) => {
          logger.captureException(err, { context: 'notification-tap-open-url', route });
        });
      } else {
        router.push(route as Href);
      }
    } else {
      logger.warn('Unknown notification category', { category });
    }
  });
}

export { clearBadgeCount } from './push-notifications';
