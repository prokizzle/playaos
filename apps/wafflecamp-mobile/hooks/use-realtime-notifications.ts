import { logger } from '@/lib/logger';
import { queryClient } from '@/lib/query-client';
import { queryKeys } from '@/lib/query-keys';
import { useAuthStore } from '@/stores/auth-store';
import { useToastStore } from '@/stores/toast-store';
import { useRealtimeChannel } from './use-realtime-channel';

interface BroadcastPayload {
  category?: string;
  title?: string;
  body?: string;
  data?: Record<string, unknown>;
}

/**
 * Subscribe to Supabase Realtime broadcast notifications for the current role.
 * Shows an in-app toast when a broadcast message is received.
 * Automatically unsubscribes on sign-out or role change, and cleanly
 * disconnects/reconnects around app background/foreground transitions.
 */
export function useRealtimeNotifications() {
  const { session, role, isLoading } = useAuthStore();

  const enabled = !isLoading && !!session && role !== 'unknown' && role !== 'applicant';
  const channelName = enabled ? `notifications:${role === 'admin' ? 'admin' : 'member'}` : null;

  useRealtimeChannel({
    // Null disables the subscription until a session/role is resolved.
    channelName,
    setup: (channel) =>
      channel.on('broadcast', { event: 'notification' }, ({ payload }) => {
        const { body, title } = (payload ?? {}) as BroadcastPayload;
        const message = body || title;
        if (message) {
          useToastStore.getState().showToast('info', message);
        }
        logger.info('Realtime notification received', { channelName, payload });
        queryClient.invalidateQueries({ queryKey: queryKeys.inboxApiAll() });
      }),
    onStatus: (status, err) => {
      if (status === 'SUBSCRIBED') {
        logger.info('Realtime channel subscribed', { channelName });
      } else if (status === 'CHANNEL_ERROR') {
        if (err) {
          logger.captureException(err, {
            context: 'realtime-notifications',
            channelName,
            status,
          });
        } else {
          logger.warn('Realtime channel error without error object', {
            context: 'realtime-notifications',
            channelName,
            status,
          });
        }
      } else if (status === 'TIMED_OUT' || status === 'CLOSED') {
        logger.warn('Realtime channel disconnected', {
          context: 'realtime-notifications',
          channelName,
          status,
          error: err,
        });
      }
    },
  });
}
