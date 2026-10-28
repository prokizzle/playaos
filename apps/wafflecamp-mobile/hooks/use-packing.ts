import { queryOptions, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { queryKeys } from '@/lib/query-keys';
import {
  addCustomPackingItem,
  removeCustomPackingItem,
  setCustomPackingStatus,
  updatePackingStatus,
} from '@/lib/services/packing';
import {
  createPackingApiWrite,
  fetchPacking,
  requirePackingContext,
} from '@/lib/services/packing-requests';
import { apiBaseUrl } from '@/lib/supabase';
import { getUserErrorMessage } from '@/lib/user-error';
import { useAuthStore } from '@/stores/auth-store';
import { useToastStore } from '@/stores/toast-store';
import type { CustomPackingItem, PackingSnapshot } from '@/types/packing';

interface AddCustomPackingItemVariables {
  name: string;
}

export const packingQueryOptions = (userId: string | undefined) =>
  queryOptions({
    queryKey: queryKeys.packingApi(userId, apiBaseUrl),
    enabled: !!userId,
    queryFn: fetchPacking,
  });

export function usePacking() {
  const userId = useAuthStore((s) => s.session?.user.id);
  return useQuery({
    ...packingQueryOptions(userId),
    select: (snapshot: PackingSnapshot) => ({
      ...snapshot,
      memberStatuses: new Map(Object.entries(snapshot.memberStatuses)),
    }),
  });
}

export function useUpdatePackingStatus() {
  const queryClient = useQueryClient();
  const userId = useAuthStore((s) => s.session?.user.id);
  const showToast = useToastStore((s) => s.showToast);

  return useMutation({
    mutationFn: async ({ itemId, status }: { itemId: string; status: string }) => {
      if (!userId) throw new Error('Not authenticated');
      const cached = queryClient.getQueryData<PackingSnapshot>(
        queryKeys.packingApi(userId, apiBaseUrl),
      );
      if (!cached) throw new Error('Refresh your packing list before saving.');
      return updatePackingStatus(createPackingApiWrite(userId, cached, itemId, status));
    },
    onMutate: async ({ itemId, status }) => {
      const queryKey = queryKeys.packingApi(userId, apiBaseUrl);
      await queryClient.cancelQueries({ queryKey });

      const previous = queryClient.getQueryData<PackingSnapshot>(queryKey);

      if (previous) {
        const updated = {
          ...previous.memberStatuses,
          [itemId]: { ...previous.memberStatuses[itemId], itemId, status },
        };
        queryClient.setQueryData<PackingSnapshot>(queryKey, {
          ...previous,
          memberStatuses: updated,
        });
      }

      return { previous };
    },
    onError: (_err, _vars, context) => {
      if (context?.previous) {
        queryClient.setQueryData(queryKeys.packingApi(userId, apiBaseUrl), context.previous);
      }
    },
    onSuccess: (result) => {
      if (result.queued) {
        showToast('info', 'Saving when back online...');
        return;
      }
      queryClient.invalidateQueries({ queryKey: queryKeys.packingApi(userId, apiBaseUrl) });
    },
  });
}

export function useAddCustomPackingItem() {
  const queryClient = useQueryClient();
  const userId = useAuthStore((s) => s.session?.user.id);
  const showToast = useToastStore((s) => s.showToast);

  const mutation = useMutation({
    mutationFn: async ({ name }: AddCustomPackingItemVariables) => {
      if (!userId) throw new Error('Not authenticated');
      const cached = queryClient.getQueryData<PackingSnapshot>(
        queryKeys.packingApi(userId, apiBaseUrl),
      );
      if (!cached) throw new Error('Refresh your packing list before saving.');
      const categoryId = cached.categories[0]?.id;
      if (!categoryId) throw new Error('No packing categories found');
      await addCustomPackingItem(name, categoryId, requirePackingContext(cached));
    },
    onMutate: async ({ name }) => {
      const queryKey = queryKeys.packingApi(userId, apiBaseUrl);
      await queryClient.cancelQueries({ queryKey });

      const previous = queryClient.getQueryData<PackingSnapshot>(queryKey);

      if (previous?.year !== undefined) {
        const tempItem: CustomPackingItem = {
          id: `temp-${Date.now()}`,
          name,
          status: 'need',
          year: previous.year,
        };
        queryClient.setQueryData<PackingSnapshot>(queryKey, {
          ...previous,
          customItems: [...previous.customItems, tempItem],
        });
      }

      return { previous };
    },
    onError: (err, _vars, context) => {
      if (context?.previous) {
        queryClient.setQueryData(queryKeys.packingApi(userId, apiBaseUrl), context.previous);
      }
      showToast('error', getUserErrorMessage(err, 'packing-add-item', 'Failed to add item.'));
    },
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.packingApi(userId, apiBaseUrl) });
    },
  });

  return mutation;
}

export function useDeleteCustomPackingItem() {
  const queryClient = useQueryClient();
  const userId = useAuthStore((s) => s.session?.user.id);

  return useMutation({
    mutationFn: async ({ id }: { id: string }) => {
      if (!userId) throw new Error('Not authenticated');
      const cached = queryClient.getQueryData<PackingSnapshot>(
        queryKeys.packingApi(userId, apiBaseUrl),
      );
      if (!cached) throw new Error('Refresh your packing list before saving.');
      await removeCustomPackingItem(id, requirePackingContext(cached));
    },
    onMutate: async ({ id }) => {
      const queryKey = queryKeys.packingApi(userId, apiBaseUrl);
      await queryClient.cancelQueries({ queryKey });

      const previous = queryClient.getQueryData<PackingSnapshot>(queryKey);

      if (previous) {
        queryClient.setQueryData<PackingSnapshot>(queryKey, {
          ...previous,
          customItems: previous.customItems.filter((item) => item.id !== id),
        });
      }

      return { previous };
    },
    onError: (_err, _vars, context) => {
      if (context?.previous) {
        queryClient.setQueryData(queryKeys.packingApi(userId, apiBaseUrl), context.previous);
      }
    },
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.packingApi(userId, apiBaseUrl) });
    },
  });
}

export function useUpdateCustomPackingStatus() {
  const queryClient = useQueryClient();
  const userId = useAuthStore((s) => s.session?.user.id);

  return useMutation({
    mutationFn: async ({ id, status }: { id: string; status: string }) => {
      if (!userId) throw new Error('Not authenticated');
      const cached = queryClient.getQueryData<PackingSnapshot>(
        queryKeys.packingApi(userId, apiBaseUrl),
      );
      if (!cached) throw new Error('Refresh your packing list before saving.');
      await setCustomPackingStatus(id, status, requirePackingContext(cached));
    },
    onMutate: async ({ id, status }) => {
      const queryKey = queryKeys.packingApi(userId, apiBaseUrl);
      await queryClient.cancelQueries({ queryKey });

      const previous = queryClient.getQueryData<PackingSnapshot>(queryKey);

      if (previous) {
        queryClient.setQueryData<PackingSnapshot>(queryKey, {
          ...previous,
          customItems: previous.customItems.map((item) =>
            item.id === id ? { ...item, status } : item,
          ),
        });
      }

      return { previous };
    },
    onError: (_err, _vars, context) => {
      if (context?.previous) {
        queryClient.setQueryData(queryKeys.packingApi(userId, apiBaseUrl), context.previous);
      }
    },
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.packingApi(userId, apiBaseUrl) });
    },
  });
}
