import { createSyncStoragePersister } from '@tanstack/query-sync-storage-persister';
import { QueryClient } from '@tanstack/react-query';
import { ApiError, isValidationStatus } from '@/lib/api';
import { logger } from '@/lib/logger';
import { syncStorage } from '@/lib/mmkv-storage';

/**
 * 400/422 mean the server rejected the payload — expected while a form is
 * mid-edit, and already surfaced to the user as a field error. Reporting them
 * would drown the real faults in noise.
 */
function isRejectedPayload(error: unknown): boolean {
  return error instanceof ApiError && isValidationStatus(error.status);
}

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 1000 * 60 * 5, // 5 minutes
      gcTime: 1000 * 60 * 60 * 24, // 24 hours (keep in memory for persistence)
      retry: 2,
    },
    mutations: {
      onError: (error) => {
        if (isRejectedPayload(error)) {
          logger.warn('mutation: payload rejected, not capturing to Sentry');
          return;
        }
        logger.captureException(error, { context: 'mutation' });
      },
    },
  },
});

export const queryPersister = createSyncStoragePersister({
  storage: syncStorage,
  key: 'wafflecamp-query-cache',
});
