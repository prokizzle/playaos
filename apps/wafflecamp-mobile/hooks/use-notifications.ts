import { queryOptions, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import { AppState, Platform } from 'react-native';
import { logger } from '@/lib/logger';
import { queryKeys } from '@/lib/query-keys';
import { acknowledgeInbox, fetchInbox, type InboxPage } from '@/lib/services/inbox-requests';
import { apiBaseUrl } from '@/lib/supabase';
import { useAuthStore } from '@/stores/auth-store';
import type { Notification } from '@/types/notifications';

const inboxQueryOptions = (userId: string) =>
  queryOptions({
    queryKey: queryKeys.inboxApi(userId, apiBaseUrl),
    queryFn: fetchInbox,
    enabled: !!userId,
    staleTime: 15_000,
  });

export const notificationsQueryOptions = (userId: string) =>
  queryOptions({
    ...inboxQueryOptions(userId),
    select: (page: InboxPage): Notification[] => page.notifications,
  });

export function useNotifications() {
  const userId = useAuthStore((s) => s.session?.user?.id);
  return useQuery(notificationsQueryOptions(userId || ''));
}

export const unreadCountQueryOptions = (userId: string) =>
  queryOptions({
    ...inboxQueryOptions(userId),
    select: (page: InboxPage) => page.unreadCount,
  });

export function useUnreadCount() {
  const userId = useAuthStore((s) => s.session?.user?.id);
  const query = useQuery(unreadCountQueryOptions(userId || ''));
  const queryClient = useQueryClient();
  useEffect(() => {
    if (!userId) return;
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active')
        void queryClient.invalidateQueries({ queryKey: queryKeys.inboxApi(userId, apiBaseUrl) });
    });
    return () => subscription.remove();
  }, [queryClient, userId]);

  useEffect(() => {
    if (query.data != null && Platform.OS !== 'web') {
      import('expo-notifications').then((mod) => {
        mod.setBadgeCountAsync(query.data).catch(() => {});
      });
    }
  }, [query.data]);

  return query;
}

export function useMarkRead() {
  const queryClient = useQueryClient();
  const userId = useAuthStore((s) => s.session?.user?.id);
  return useMutation({
    mutationFn: async (notificationId: string) => {
      if (!userId) throw new Error('Not authenticated');
      const page = queryClient.getQueryData<InboxPage>(queryKeys.inboxApi(userId, apiBaseUrl));
      await acknowledgeInbox([notificationId], page?.receiptContext);
    },
    onSuccess: () => {
      if (userId) {
        queryClient.invalidateQueries({ queryKey: queryKeys.inboxApi(userId, apiBaseUrl) });
      }
    },
    onError: (err) => {
      logger.captureException(err, { context: 'mark-notification-read' });
    },
  });
}

export function useMarkAllRead() {
  const queryClient = useQueryClient();
  const userId = useAuthStore((s) => s.session?.user?.id);
  return useMutation({
    mutationFn: async (unreadIds: string[]) => {
      if (!userId || unreadIds.length === 0) return;
      const page = queryClient.getQueryData<InboxPage>(queryKeys.inboxApi(userId, apiBaseUrl));
      await acknowledgeInbox(unreadIds, page?.receiptContext);
    },
    onSuccess: () => {
      if (userId) {
        queryClient.invalidateQueries({ queryKey: queryKeys.inboxApi(userId, apiBaseUrl) });
      }
    },
    onError: (err) => {
      logger.captureException(err, { context: 'mark-all-notifications-read' });
    },
  });
}
