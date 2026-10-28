import { useMutation } from '@tanstack/react-query';
import { openUrl } from '@/lib/browser';
import { logger } from '@/lib/logger';
import { URLS } from '@/lib/urls';

export function useDeleteAccount() {
  return useMutation({
    // The website owns authentication, confirmation and deletion. A completed
    // browser visit is not proof of deletion and must not clear the native session.
    mutationFn: () => openUrl(URLS.memberDeleteAccount),
    onError: (error) => {
      logger.captureException(error, { context: 'delete-account' });
    },
  });
}
