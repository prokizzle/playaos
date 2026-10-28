import { queryOptions, useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { queryKeys } from '@/lib/query-keys';
import { apiBaseUrl } from '@/lib/supabase';
import { selectSessionUserIdOrEmpty } from '@/stores/auth-selectors';
import { useAuthStore } from '@/stores/auth-store';

export interface ImportantDate {
  id: string;
  title: string;
  description: string | null;
  date: string;
  is_visible: boolean | null;
}

export const importantDatesQueryOptions = (userId: string) =>
  queryOptions({
    queryKey: queryKeys.importantDatesApi(userId, apiBaseUrl),
    queryFn: async (): Promise<ImportantDate[]> => {
      const response = await api.get<{
        year: number;
        dates: { id: string; title: string; description: string | null; date: string }[];
      }>('/api/member/important-dates');
      return response.dates.map((row) => ({
        id: row.id,
        title: row.title,
        description: row.description,
        date: row.date,
        is_visible: true,
      }));
    },
    enabled: !!userId,
  });

export function useImportantDates() {
  const userId = useAuthStore(selectSessionUserIdOrEmpty);
  return useQuery(importantDatesQueryOptions(userId));
}
