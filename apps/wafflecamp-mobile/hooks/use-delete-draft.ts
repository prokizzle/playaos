import { useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { queryKeys } from '@/lib/query-keys';

export function useDeleteDraft() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async () => api.delete('/api/member/application'),
    onSuccess: () => qc.invalidateQueries({ queryKey: queryKeys.applicationAll() }),
  });
}
