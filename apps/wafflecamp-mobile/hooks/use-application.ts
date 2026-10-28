import { queryOptions, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { logger } from '@/lib/logger';
import { queryKeys } from '@/lib/query-keys';
import { getUserErrorMessage } from '@/lib/user-error';
import { selectSessionUserIdOrEmpty } from '@/stores/auth-selectors';
import { useAuthStore } from '@/stores/auth-store';
import { useToastStore } from '@/stores/toast-store';
import type {
  ApplicationData,
  ApplicationDraftRequest,
  ApplicationSubmitRequest,
} from '@/types/application';

/** Shape returned by GET /api/member/application */
interface ApplicationResponse {
  hasApplication: boolean;
  application: ApplicationData | null;
  profile: {
    firstName: string;
    lastName: string;
    email: string;
    phone: string;
    birthday?: string;
    homeCity?: string;
    role: string;
    status: string;
  };
}

export const applicationQueryOptions = (userId: string) =>
  queryOptions({
    queryKey: queryKeys.application(userId),
    queryFn: () => api.get<ApplicationResponse>('/api/member/application'),
    enabled: !!userId,
  });

export function useApplication() {
  const userId = useAuthStore(selectSessionUserIdOrEmpty);
  return useQuery(applicationQueryOptions(userId));
}

export interface SaveDraftVariables {
  draft: ApplicationDraftRequest;
  signal?: AbortSignal;
}

export function useSaveDraft() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ draft, signal }: SaveDraftVariables) =>
      api.patch('/api/member/application', draft, { signal }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.applicationAll() });
    },
  });
}

export function useSubmitApplication() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (data: ApplicationSubmitRequest) => api.post('/api/member/application', data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.applicationAll() });
    },
    onError: (error) => {
      logger.captureException(error, { context: 'application-submit' });
      useToastStore
        .getState()
        .showToast(
          'error',
          getUserErrorMessage(error, 'application-submit', 'Failed to submit application.'),
        );
    },
  });
}
