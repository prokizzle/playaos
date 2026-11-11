import {
  type MutateOptions,
  queryOptions,
  type UseMutationResult,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import { selectedEventId, useSelectedEventId } from '@/lib/event-scope';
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

/** One event's list (null: the server picks). The key pins the event its rows belong to. */
export const packingQueryOptions = (userId: string | undefined, eventId: string | null = null) =>
  queryOptions({
    queryKey: queryKeys.packingApi(userId, apiBaseUrl, eventId),
    enabled: !!userId,
    queryFn: () => fetchPacking(eventId),
  });

/**
 * The list a write targets, captured once when the member acts (playa-0i3qp.11.4.7): its cache key
 * and the snapshot whose write context carries the event. The optimistic update and the request both
 * use this capture, so a pick changed while the write is pending cannot split them across events.
 */
interface PackingTarget {
  queryKey: ReturnType<typeof queryKeys.packingApi>;
  list: PackingSnapshot | undefined;
}

type Targeted<V> = V & { target: PackingTarget };

interface PackingMutationContext {
  previous: PackingSnapshot | undefined;
  queryKey: PackingTarget['queryKey'];
}

/** The list for the member's pick right now. */
function capturePackingTarget(
  queryClient: ReturnType<typeof useQueryClient>,
  userId: string | undefined,
): PackingTarget {
  const queryKey = queryKeys.packingApi(userId, apiBaseUrl, selectedEventId());
  return { queryKey, list: queryClient.getQueryData<PackingSnapshot>(queryKey) };
}

/** The captured snapshot, or the error a save without a loaded list gets. */
function requireTargetList(userId: string | undefined, target: PackingTarget): PackingSnapshot {
  if (!userId) throw new Error('Not authenticated');
  if (!target.list) throw new Error('Refresh your packing list before saving.');
  return target.list;
}

/** `mutate`/`mutateAsync` that capture the target at the call, so callers pass only their fields. */
function withTarget<V, R>(
  mutation: UseMutationResult<R, Error, Targeted<V>, PackingMutationContext>,
  capture: () => PackingTarget,
) {
  type Options = MutateOptions<R, Error, Targeted<V>, PackingMutationContext>;
  return {
    ...mutation,
    mutate: (variables: V, options?: Options) =>
      mutation.mutate({ ...variables, target: capture() }, options),
    mutateAsync: (variables: V, options?: Options) =>
      mutation.mutateAsync({ ...variables, target: capture() }, options),
  };
}

/** Every event's list for this account, for invalidation. */
function allPackingKey(userId: string | undefined) {
  return queryKeys.packingApi(userId, apiBaseUrl);
}

export function usePacking() {
  const userId = useAuthStore((s) => s.session?.user.id);
  const eventId = useSelectedEventId();
  return useQuery({
    ...packingQueryOptions(userId, eventId),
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

  const mutation = useMutation({
    // The write queues itself offline, so it must run now, not pause until reconnect.
    networkMode: 'always',
    mutationFn: async ({ itemId, status, target }: Targeted<{ itemId: string; status: string }>) =>
      updatePackingStatus(
        createPackingApiWrite(userId ?? '', requireTargetList(userId, target), itemId, status),
      ),
    onMutate: async ({ itemId, status, target: { queryKey, list: previous } }) => {
      await queryClient.cancelQueries({ queryKey });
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
      return { previous, queryKey };
    },
    onError: (_err, _vars, context) => {
      if (context?.previous) {
        queryClient.setQueryData(context.queryKey, context.previous);
      }
    },
    onSuccess: (result) => {
      if (result.queued) {
        showToast('info', 'Saving when back online...');
        return;
      }
      queryClient.invalidateQueries({ queryKey: allPackingKey(userId) });
    },
  });
  return withTarget(mutation, () => capturePackingTarget(queryClient, userId));
}

export function useAddCustomPackingItem() {
  const queryClient = useQueryClient();
  const userId = useAuthStore((s) => s.session?.user.id);
  const showToast = useToastStore((s) => s.showToast);

  const mutation = useMutation({
    mutationFn: async ({ name, target }: Targeted<AddCustomPackingItemVariables>) => {
      const list = requireTargetList(userId, target);
      const categoryId = list.categories[0]?.id;
      if (!categoryId) throw new Error('No packing categories found');
      await addCustomPackingItem(name, categoryId, requirePackingContext(list));
    },
    onMutate: async ({ name, target: { queryKey, list: previous } }) => {
      await queryClient.cancelQueries({ queryKey });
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
      return { previous, queryKey };
    },
    onError: (err, _vars, context) => {
      if (context?.previous) {
        queryClient.setQueryData(context.queryKey, context.previous);
      }
      showToast('error', getUserErrorMessage(err, 'packing-add-item', 'Failed to add item.'));
    },
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: allPackingKey(userId) });
    },
  });
  return withTarget(mutation, () => capturePackingTarget(queryClient, userId));
}

export function useDeleteCustomPackingItem() {
  const queryClient = useQueryClient();
  const userId = useAuthStore((s) => s.session?.user.id);

  const mutation = useMutation({
    mutationFn: async ({ id, target }: Targeted<{ id: string }>) => {
      await removeCustomPackingItem(id, requirePackingContext(requireTargetList(userId, target)));
    },
    onMutate: async ({ id, target: { queryKey, list: previous } }) => {
      await queryClient.cancelQueries({ queryKey });
      if (previous) {
        queryClient.setQueryData<PackingSnapshot>(queryKey, {
          ...previous,
          customItems: previous.customItems.filter((item) => item.id !== id),
        });
      }
      return { previous, queryKey };
    },
    onError: (_err, _vars, context) => {
      if (context?.previous) {
        queryClient.setQueryData(context.queryKey, context.previous);
      }
    },
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: allPackingKey(userId) });
    },
  });
  return withTarget(mutation, () => capturePackingTarget(queryClient, userId));
}

export function useUpdateCustomPackingStatus() {
  const queryClient = useQueryClient();
  const userId = useAuthStore((s) => s.session?.user.id);

  const mutation = useMutation({
    mutationFn: async ({ id, status, target }: Targeted<{ id: string; status: string }>) => {
      const context = requirePackingContext(requireTargetList(userId, target));
      await setCustomPackingStatus(id, status, context);
    },
    onMutate: async ({ id, status, target: { queryKey, list: previous } }) => {
      await queryClient.cancelQueries({ queryKey });
      if (previous) {
        queryClient.setQueryData<PackingSnapshot>(queryKey, {
          ...previous,
          customItems: previous.customItems.map((item) =>
            item.id === id ? { ...item, status } : item,
          ),
        });
      }
      return { previous, queryKey };
    },
    onError: (_err, _vars, context) => {
      if (context?.previous) {
        queryClient.setQueryData(context.queryKey, context.previous);
      }
    },
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: allPackingKey(userId) });
    },
  });
  return withTarget(mutation, () => capturePackingTarget(queryClient, userId));
}
