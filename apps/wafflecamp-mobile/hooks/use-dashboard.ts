import { queryOptions, useQuery } from '@tanstack/react-query';
import { localDateKey } from '@/lib/camp-year';
import { queryKeys } from '@/lib/query-keys';
import { fetchDashboard } from '@/lib/services/dashboard-requests';
import { apiBaseUrl } from '@/lib/supabase';
import { useAuthStore } from '@/stores/auth-store';

export function dashboardQueryOptions(userId: string) {
  const dateFrom = localDateKey();
  return queryOptions({
    queryKey: queryKeys.dashboardApi(userId, apiBaseUrl, dateFrom),
    queryFn: () => fetchDashboard(dateFrom),
    enabled: !!userId,
  });
}

export function useDashboard() {
  const userId = useAuthStore((s) => s.session?.user?.id);
  return useQuery(dashboardQueryOptions(userId || ''));
}
