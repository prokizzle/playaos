import { queryOptions, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { queryKeys } from '@/lib/query-keys';
import { requestBikeRental } from '@/lib/services/bikes';
import { ACTIVE_BIKE_RESERVATION_PATTERN, getUserErrorMessage } from '@/lib/user-error';
import { useAuthStore } from '@/stores/auth-store';
import { useToastStore } from '@/stores/toast-store';
import type { BikeResponse } from '@/types/bike';

export function bikesQueryOptions(userId: string) {
  return queryOptions({
    queryKey: queryKeys.bikes(userId),
    queryFn: (): Promise<BikeResponse> => api.get<BikeResponse>('/api/member/bikes'),
    enabled: !!userId,
  });
}

export function useBikes() {
  const userId = useAuthStore((s) => s.session?.user?.id) ?? '';
  return useQuery(bikesQueryOptions(userId));
}

export function useRequestBikeRental() {
  const queryClient = useQueryClient();
  const showToast = useToastStore((s) => s.showToast);
  return useMutation({
    mutationFn: requestBikeRental,
    onSuccess: (result) => {
      if (result.queued) {
        showToast('info', 'Bike request saved and will sync when back online.');
        return;
      }
      queryClient.invalidateQueries({ queryKey: queryKeys.bikesAll() });
      showToast('success', 'Bike rental requested!');
    },
    onError: (error) => {
      const message = error instanceof Error ? error.message : String(error);
      if (ACTIVE_BIKE_RESERVATION_PATTERN.test(message)) {
        queryClient.invalidateQueries({ queryKey: queryKeys.bikesAll() });
      }
      showToast(
        'error',
        getUserErrorMessage(error, 'bike-rental-request', 'Failed to request bike rental.'),
      );
    },
  });
}
