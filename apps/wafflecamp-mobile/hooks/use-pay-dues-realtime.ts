import type { QueryClient } from '@tanstack/react-query';
import { logger } from '@/lib/logger';
import { queryKeys } from '@/lib/query-keys';
import { useRealtimeChannel } from './use-realtime-channel';

/**
 * Subscribe to Supabase Realtime postgres_changes on dues_payments for the current user.
 * When a new payment row is inserted (e.g. after Givebutter webhook), invalidate pay-dues-data
 * so the wizard sees updated hasPaidBaseDues without refetch-on-focus only.
 *
 * Requires dues_payments to be in the supabase_realtime publication:
 *   alter publication supabase_realtime add table dues_payments;
 *
 * Cleanly disconnects/reconnects around app background/foreground transitions to
 * prevent iOS from force-closing the WebSocket (code 1001) and triggering a
 * spurious CHANNEL_ERROR.
 */
export function usePayDuesRealtime(userId: string | null, queryClient: QueryClient) {
  useRealtimeChannel({
    // Null disables the subscription when there's no signed-in user.
    channelName: userId ? 'pay-dues-payments' : null,
    setup: (channel) =>
      channel.on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'dues_payments',
          filter: `paid_by_user_id=eq.${userId}`,
        },
        () => {
          logger.info('Pay dues: payment row inserted, invalidating pay-dues-data');
          queryClient.invalidateQueries({ queryKey: queryKeys.payDuesDataAll() });
          queryClient.invalidateQueries({ queryKey: queryKeys.dashboardAll() });
        },
      ),
    onStatus: (status, err) => {
      if (status === 'SUBSCRIBED') {
        logger.info('Pay dues Realtime subscribed', { userId });
      } else if (status === 'CHANNEL_ERROR') {
        if (err) {
          logger.captureException(err, {
            context: 'pay-dues-realtime',
            userId,
            status,
          });
        } else {
          logger.warn('Pay dues Realtime channel error without error object', {
            context: 'pay-dues-realtime',
            userId,
            status,
          });
        }
      } else if (status === 'TIMED_OUT' || status === 'CLOSED') {
        logger.warn('Pay dues Realtime channel disconnected', {
          context: 'pay-dues-realtime',
          userId,
          status,
          error: err,
        });
      }
    },
  });
}
