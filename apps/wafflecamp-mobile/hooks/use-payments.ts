import { queryOptions, useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { queryKeys } from '@/lib/query-keys';
import { useAuthStore } from '@/stores/auth-store';
import type { PaymentsResponse } from '@/types/payments';

export function paymentsQueryOptions(userId: string) {
  return queryOptions({
    queryKey: queryKeys.payments(userId),
    queryFn: (): Promise<PaymentsResponse> => api.get<PaymentsResponse>('/api/member/payments'),
    enabled: !!userId,
  });
}

export function usePayments() {
  const userId = useAuthStore((s) => s.session?.user?.id);
  return useQuery(paymentsQueryOptions(userId || ''));
}
