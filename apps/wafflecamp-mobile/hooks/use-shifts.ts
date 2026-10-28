import { queryOptions, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { localDateKey } from '@/lib/camp-year';
import { logger } from '@/lib/logger';
import { queryKeys } from '@/lib/query-keys';
import { fetchShifts } from '@/lib/services/shift-requests';
import { cancelShift, signUpForShift } from '@/lib/services/shifts';
import { apiBaseUrl } from '@/lib/supabase';
import { getUserErrorMessage } from '@/lib/user-error';
import { useAuthStore } from '@/stores/auth-store';
import { useToastStore } from '@/stores/toast-store';

export function availableShiftsQueryOptions(userId: string) {
  const dateFrom = localDateKey();
  return queryOptions({
    queryKey: queryKeys.shiftsApi(userId, apiBaseUrl, 'available', dateFrom),
    queryFn: () => fetchShifts('available', dateFrom),
    enabled: !!userId,
  });
}

export function myShiftsQueryOptions(userId: string) {
  const dateFrom = localDateKey();
  return queryOptions({
    queryKey: queryKeys.shiftsApi(userId, apiBaseUrl, 'my-shifts', dateFrom),
    queryFn: () => fetchShifts('my-shifts', dateFrom),
    enabled: !!userId,
  });
}

export function useAvailableShifts() {
  const userId = useAuthStore((s) => s.session?.user?.id);
  return useQuery(availableShiftsQueryOptions(userId || ''));
}

export function useMyShifts() {
  const userId = useAuthStore((s) => s.session?.user?.id);
  return useQuery(myShiftsQueryOptions(userId || ''));
}

// Mutations delegated to lib/services/shifts
export function useSignUpForShift() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: signUpForShift,
    onSuccess: (result) => {
      if (result.queued) {
        useToastStore
          .getState()
          .showToast('info', 'Shift signup saved and will sync when back online.');
        return;
      }

      queryClient.invalidateQueries({ queryKey: queryKeys.shiftsAll() });
      queryClient.invalidateQueries({ queryKey: queryKeys.dashboardAll() });
    },
    onError: (error) => {
      logger.captureException(error, { context: 'shift-signup' });
      useToastStore
        .getState()
        .showToast(
          'error',
          getUserErrorMessage(error, 'shift-signup', 'Failed to sign up for shift.'),
        );
    },
  });
}

export function useCancelShift() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: cancelShift,
    onSuccess: (result) => {
      if (result.queued) {
        useToastStore
          .getState()
          .showToast('info', 'Shift cancellation saved and will sync when back online.');
        return;
      }

      queryClient.invalidateQueries({ queryKey: queryKeys.shiftsAll() });
      queryClient.invalidateQueries({ queryKey: queryKeys.dashboardAll() });
    },
    onError: (error) => {
      logger.captureException(error, { context: 'shift-cancel' });
      useToastStore
        .getState()
        .showToast('error', getUserErrorMessage(error, 'shift-cancel', 'Failed to cancel shift.'));
    },
  });
}
