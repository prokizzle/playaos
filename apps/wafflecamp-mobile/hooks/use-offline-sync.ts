import NetInfo from '@react-native-community/netinfo';
import { onlineManager, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { logger } from '@/lib/logger';
import {
  clearOfflineMutations,
  flushOfflineMutations,
  getQueuedOfflineMutations,
  subscribeOfflineMutationQueue,
} from '@/lib/offline/mutation-queue';
import { isOnlineFromNetInfo } from '@/lib/offline/network';
import { queryKeys } from '@/lib/query-keys';
import { useToastStore } from '@/stores/toast-store';

export function useOfflineSync(userId?: string) {
  const queryClient = useQueryClient();
  const showToast = useToastStore((s) => s.showToast);
  const [isOnline, setIsOnline] = useState(true);
  const [isFlushing, setIsFlushing] = useState(false);
  const [queuedCount, setQueuedCount] = useState(() => getQueuedOfflineMutations().length);
  const isFlushingRef = useRef(false);
  const lastAuthenticatedUserIdRef = useRef<string | undefined>(userId);

  useEffect(() => {
    let mounted = true;

    const previousAuthenticatedUserId = lastAuthenticatedUserIdRef.current;

    if (!userId && previousAuthenticatedUserId) {
      clearOfflineMutations();
      setQueuedCount(0);
    } else if (userId && previousAuthenticatedUserId && previousAuthenticatedUserId !== userId) {
      clearOfflineMutations();
      setQueuedCount(0);
    } else if (!userId) {
      setQueuedCount(0);
    }
    if (userId) {
      lastAuthenticatedUserIdRef.current = userId;
    }

    const syncNow = async (online: boolean) => {
      if (!mounted) {
        return;
      }
      setIsOnline(online);
      onlineManager.setOnline(online);

      if (!userId || !online || isFlushingRef.current) {
        return;
      }

      const pending = getQueuedOfflineMutations().length;
      setQueuedCount(pending);
      if (!pending) {
        return;
      }

      setIsFlushing(true);
      isFlushingRef.current = true;
      try {
        const processed = await flushOfflineMutations();
        if (processed > 0 && mounted) {
          await Promise.all([
            queryClient.invalidateQueries({ queryKey: queryKeys.packingAll() }),
            queryClient.invalidateQueries({ queryKey: queryKeys.profileAll() }),
            queryClient.invalidateQueries({ queryKey: queryKeys.dashboardAll() }),
            queryClient.invalidateQueries({ queryKey: queryKeys.shelterAll() }),
            queryClient.invalidateQueries({ queryKey: queryKeys.bikesAll() }),
            queryClient.invalidateQueries({ queryKey: queryKeys.shiftsAll() }),
            queryClient.invalidateQueries({ queryKey: queryKeys.gatesAll() }),
          ]);
          if (mounted) showToast('success', 'Saved offline changes after reconnecting.');
        }
      } finally {
        isFlushingRef.current = false;
        if (mounted) {
          setIsFlushing(false);
          setQueuedCount(getQueuedOfflineMutations().length);
        }
      }
    };

    const setup = async () => {
      const initial = await NetInfo.fetch();
      await syncNow(isOnlineFromNetInfo(initial));
    };
    void setup().catch((error: unknown) => {
      logger.captureException(error, { context: 'offline-sync-setup' });
    });

    const unsubscribeQueue = subscribeOfflineMutationQueue((count) => {
      if (!mounted) {
        return;
      }
      setQueuedCount(count);
    });

    const unsub = NetInfo.addEventListener((state) => {
      void syncNow(isOnlineFromNetInfo(state)).catch((error: unknown) => {
        logger.captureException(error, { context: 'offline-sync-reconnect' });
      });
    });

    return () => {
      mounted = false;
      unsub();
      unsubscribeQueue();
    };
  }, [queryClient, showToast, userId]);

  return { isOnline, isFlushing, queuedCount };
}
