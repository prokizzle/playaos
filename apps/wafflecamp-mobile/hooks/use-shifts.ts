import { queryOptions, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { localDateKey } from '@/lib/camp-year';
import { useSelectedEventId } from '@/lib/event-scope';
import { logger } from '@/lib/logger';
import { queryKeys } from '@/lib/query-keys';
import { fetchShifts } from '@/lib/services/shift-requests';
import { cancelShift, signUpForShift } from '@/lib/services/shifts';
import { apiBaseUrl } from '@/lib/supabase';
import { getUserErrorMessage } from '@/lib/user-error';
import { useAuthStore } from '@/stores/auth-store';
import { useToastStore } from '@/stores/toast-store';

function shiftsQueryOptions(
  userId: string,
  eventId: string | null,
  type: 'available' | 'my-shifts',
) {
  const dateFrom = localDateKey();
  return queryOptions({
    queryKey: queryKeys.shiftsApi(userId, apiBaseUrl, eventId, type, dateFrom),
    queryFn: () => fetchShifts(type, dateFrom, eventId),
    enabled: !!userId,
  });
}

export function availableShiftsQueryOptions(userId: string, eventId: string | null) {
  return shiftsQueryOptions(userId, eventId, 'available');
}

export function myShiftsQueryOptions(userId: string, eventId: string | null) {
  return shiftsQueryOptions(userId, eventId, 'my-shifts');
}

export function useAvailableShifts() {
  const userId = useAuthStore((s) => s.session?.user?.id);
  return useQuery(availableShiftsQueryOptions(userId || '', useSelectedEventId()));
}

export function useMyShifts() {
  const userId = useAuthStore((s) => s.session?.user?.id);
  return useQuery(myShiftsQueryOptions(userId || '', useSelectedEventId()));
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
