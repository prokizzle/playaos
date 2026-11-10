import { queryOptions, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useSelectedEventId } from '@/lib/event-scope';
import { logger } from '@/lib/logger';
import { queryKeys } from '@/lib/query-keys';
import {
  createShelter,
  fetchShelter,
  generateShelterName,
  inviteToShelter,
  joinShelter,
  leaveShelter,
  removeShelter,
  respondToInvite,
} from '@/lib/services/shelter';
import { apiBaseUrl } from '@/lib/supabase';
import { getUserErrorMessage } from '@/lib/user-error';
import { useAuthStore } from '@/stores/auth-store';
import { useToastStore } from '@/stores/toast-store';
import type { ShelterResponse } from '@/types/shelter';

export function shelterQueryOptions(userId: string, eventId: string | null) {
  return queryOptions({
    queryKey: queryKeys.shelter(userId, eventId),
    queryFn: (): Promise<ShelterResponse> => fetchShelter(eventId),
    enabled: !!userId,
  });
}

export function useShelter() {
  const userId = useAuthStore((s) => s.session?.user?.id) ?? '';
  return useQuery(shelterQueryOptions(userId, useSelectedEventId()));
}

export function useCreateShelter() {
  const queryClient = useQueryClient();
  const userId = useAuthStore((s) => s.session?.user?.id);
  return useMutation({
    mutationFn: createShelter,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.shelterAll() });
      queryClient.invalidateQueries({
        queryKey: queryKeys.directoryOptionsApi(userId ?? '', apiBaseUrl),
      });
      queryClient.invalidateQueries({ queryKey: queryKeys.dashboardAll() });
      useToastStore.getState().showToast('success', 'Shelter created!');
    },
    onError: (error) => {
      logger.captureException(error, { context: 'shelter-create' });
      useToastStore
        .getState()
        .showToast(
          'error',
          getUserErrorMessage(error, 'shelter-create', 'Failed to create shelter.'),
        );
    },
  });
}

export function useJoinShelter() {
  const queryClient = useQueryClient();
  const userId = useAuthStore((s) => s.session?.user?.id);
  return useMutation({
    mutationFn: joinShelter,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.shelterAll() });
      queryClient.invalidateQueries({
        queryKey: queryKeys.directoryOptionsApi(userId ?? '', apiBaseUrl),
      });
      queryClient.invalidateQueries({ queryKey: queryKeys.dashboardAll() });
      useToastStore.getState().showToast('success', 'Joined shelter!');
    },
    onError: (error) => {
      logger.captureException(error, { context: 'shelter-join' });
      useToastStore
        .getState()
        .showToast('error', getUserErrorMessage(error, 'shelter-join', 'Failed to join shelter.'));
    },
  });
}

export function useLeaveShelter() {
  const queryClient = useQueryClient();
  const userId = useAuthStore((s) => s.session?.user?.id);
  return useMutation({
    mutationFn: leaveShelter,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.shelterAll() });
      queryClient.invalidateQueries({
        queryKey: queryKeys.directoryOptionsApi(userId ?? '', apiBaseUrl),
      });
      queryClient.invalidateQueries({ queryKey: queryKeys.dashboardAll() });
      useToastStore.getState().showToast('success', 'Left shelter.');
    },
    onError: (error) => {
      logger.captureException(error, { context: 'shelter-leave' });
      useToastStore
        .getState()
        .showToast(
          'error',
          getUserErrorMessage(error, 'shelter-leave', 'Failed to leave shelter.'),
        );
    },
  });
}

export function useDeleteShelter() {
  const queryClient = useQueryClient();
  const userId = useAuthStore((s) => s.session?.user?.id);
  return useMutation({
    mutationFn: removeShelter,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.shelterAll() });
      queryClient.invalidateQueries({
        queryKey: queryKeys.directoryOptionsApi(userId ?? '', apiBaseUrl),
      });
      queryClient.invalidateQueries({ queryKey: queryKeys.dashboardAll() });
      useToastStore.getState().showToast('success', 'Shelter deleted.');
    },
    onError: (error) => {
      logger.captureException(error, { context: 'shelter-delete' });
      useToastStore
        .getState()
        .showToast(
          'error',
          getUserErrorMessage(error, 'shelter-delete', 'Failed to delete shelter.'),
        );
    },
  });
}

export function useInviteToShelter() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ shelterId, inviteeUserId }: { shelterId: string; inviteeUserId: string }) =>
      inviteToShelter(shelterId, inviteeUserId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.shelterAll() });
      useToastStore.getState().showToast('success', 'Invitation sent!');
    },
    onError: (error) => {
      logger.captureException(error, { context: 'shelter-invite' });
      useToastStore
        .getState()
        .showToast(
          'error',
          getUserErrorMessage(error, 'shelter-invite', 'Failed to send invitation.'),
        );
    },
  });
}

export function useRespondToInvite() {
  const queryClient = useQueryClient();
  const userId = useAuthStore((s) => s.session?.user?.id);
  return useMutation({
    mutationFn: ({ assignmentId, accept }: { assignmentId: string; accept: boolean }) =>
      respondToInvite(assignmentId, accept),
    onSuccess: (result, { accept }) => {
      queryClient.invalidateQueries({ queryKey: queryKeys.shelterAll() });
      queryClient.invalidateQueries({
        queryKey: queryKeys.directoryOptionsApi(userId ?? '', apiBaseUrl),
      });
      queryClient.invalidateQueries({ queryKey: queryKeys.dashboardAll() });
      useToastStore
        .getState()
        .showToast(
          'success',
          result.queued
            ? 'Response saved and will sync when back online.'
            : accept
              ? 'Invitation accepted!'
              : 'Invitation declined.',
        );
    },
    onError: (error) => {
      logger.captureException(error, { context: 'shelter-respond' });
      useToastStore
        .getState()
        .showToast(
          'error',
          getUserErrorMessage(error, 'shelter-respond', 'Failed to respond to invitation.'),
        );
    },
  });
}

export function useGenerateShelterName() {
  return useMutation({
    mutationFn: generateShelterName,
    onError: (error) => {
      logger.captureException(error, { context: 'shelter-generate-name' });
      useToastStore
        .getState()
        .showToast(
          'error',
          getUserErrorMessage(error, 'shelter-generate-name', 'Failed to generate name.'),
        );
    },
  });
}
