import { queryOptions, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { TRANSPORT_MODES } from '@/constants/transport';
import { api } from '@/lib/api';
import { selectedEventId, useSelectedEventId } from '@/lib/event-scope';
import { enqueueOfflineMutation } from '@/lib/offline/mutation-queue';
import { getIsOnline } from '@/lib/offline/network';
import { queryKeys } from '@/lib/query-keys';
import {
  createProfileApiWrite,
  executeProfileApiWrite,
  fetchProfile,
} from '@/lib/services/profile-requests';
import { apiBaseUrl } from '@/lib/supabase';
import { useAuthStore } from '@/stores/auth-store';
import { useToastStore } from '@/stores/toast-store';
import { type MemberProfile, type PushNotificationPrefs } from '@/types/member';

/** The member's profile for `eventId` (null: unscoped). The key pins the event it was read for. */
export function profileQueryOptions(userId: string, eventId: string | null = null) {
  return queryOptions({
    queryKey: queryKeys.profileApi(userId, apiBaseUrl, eventId),
    queryFn: async (): Promise<MemberProfile> => {
      const [profile, notifications, preferences] = await Promise.all([
        fetchProfile(eventId),
        api.get<{ topics: { id: keyof PushNotificationPrefs; enabled: boolean }[] }>(
          '/api/member/notifications',
        ),
        api.get<{ emailMarketingOptIn: boolean }>('/api/member/preferences'),
      ]);
      if (!profile?.id) throw new Error('Profile not found');
      const validModes = new Set(TRANSPORT_MODES.map((mode) => mode.value));
      const topicEnabled = (id: keyof PushNotificationPrefs) =>
        notifications.topics.find((topic) => topic.id === id)?.enabled ?? true;
      return {
        ...profile,
        profileApiBaseUrl: apiBaseUrl,
        // API photo URLs belong to the selected backend; never rewrite them to the legacy project.
        transportMode: validModes.has(profile.transportMode ?? '')
          ? profile.transportMode
          : undefined,
        departureTransportMode: validModes.has(profile.departureTransportMode ?? '')
          ? profile.departureTransportMode
          : undefined,
        pushNotificationPrefs: {
          shift_reminders: topicEnabled('shift_reminders'),
          event_updates: topicEnabled('event_updates'),
          camp_announcements: topicEnabled('camp_announcements'),
          payment_reminders: topicEnabled('payment_reminders'),
          document_requests: topicEnabled('document_requests'),
        },
        emailMarketingOptIn: preferences.emailMarketingOptIn,
      };
    },
    enabled: !!userId,
  });
}

export function useProfile() {
  const userId = useAuthStore((s) => s.session?.user?.id);
  const eventId = useSelectedEventId();
  return useQuery(profileQueryOptions(userId || '', eventId));
}

/**
 * The annual profile, whatever event is picked. Onboarding gates on it: an event the member has no
 * participation in reads a null year and attendance, which must not lock them out of the app.
 */
export function useAnnualProfile() {
  const userId = useAuthStore((s) => s.session?.user?.id);
  return useQuery(profileQueryOptions(userId || '', null));
}

export function useUpdateNotificationPrefs() {
  const queryClient = useQueryClient();
  const userId = useAuthStore((s) => s.session?.user?.id);

  return useMutation({
    mutationFn: async (prefs: PushNotificationPrefs) => {
      if (!userId) throw new Error('Not authenticated');
      await api.patch('/api/member/notifications', prefs);
    },
    onSuccess: () => {
      if (!userId) return;
      queryClient.invalidateQueries({ queryKey: queryKeys.profileApi(userId, apiBaseUrl) });
    },
  });
}

/** Update Community Updates consent; the authenticated server records its timestamps. */
export function useUpdateEmailMarketingOptIn() {
  const queryClient = useQueryClient();
  const userId = useAuthStore((s) => s.session?.user?.id);

  return useMutation({
    mutationFn: async (optIn: boolean) => {
      if (!userId) throw new Error('Not authenticated');
      await api.patch('/api/member/preferences', { emailMarketingOptIn: optIn });
    },
    onSuccess: () => {
      if (!userId) return;
      queryClient.invalidateQueries({ queryKey: queryKeys.profileApi(userId, apiBaseUrl) });
    },
  });
}

/** Onboarding's attendance answer: always the annual row, as `useAnnualProfile` reads it. */
export function useUpdateCampYear() {
  return useUpdateProfile({ scope: 'annual' });
}

interface UpdateProfileOptions {
  /** `selected` (default): the picked event. `annual`: no event, for onboarding's annual reads. */
  scope?: 'selected' | 'annual';
}

export function useUpdateProfile({ scope = 'selected' }: UpdateProfileOptions = {}) {
  const queryClient = useQueryClient();
  const userId = useAuthStore((s) => s.session?.user?.id);
  const showToast = useToastStore((s) => s.showToast);

  return useMutation({
    // The save queues itself offline, so it must run (and capture the event) now: a paused
    // mutation would reach the queue only after reconnect, under whatever event is picked then.
    networkMode: 'always',
    mutationFn: async (data: Partial<MemberProfile>) => {
      if (!userId) throw new Error('Not authenticated');
      // The event picked when the member acts, captured before any wait (playa-0i3qp.11.4.7).
      const eventId = scope === 'annual' ? null : selectedEventId();
      const isOnline = await getIsOnline();
      const cached = queryClient.getQueryData<MemberProfile>(
        queryKeys.profileApi(userId, apiBaseUrl, eventId),
      );
      const profile =
        (cached?.profileWriteVersion === 1 && cached.profileApiBaseUrl === apiBaseUrl
          ? cached
          : undefined) ??
        (isOnline
          ? { ...(await fetchProfile(eventId)), profileApiBaseUrl: apiBaseUrl }
          : undefined);
      if (!profile) throw new Error('Load your profile while online before saving offline edits.');
      const write = createProfileApiWrite(userId, profile, data);
      if (!isOnline) {
        enqueueOfflineMutation({ kind: 'profile-api-v1', payload: write });
        return { queued: true as const };
      }
      await executeProfileApiWrite(write);
      return { queued: false as const };
    },
    onSuccess: (result) => {
      if (result.queued) {
        showToast('info', 'Saving profile updates when back online...');
        return;
      }
      if (!userId) return;
      queryClient.invalidateQueries({ queryKey: queryKeys.profileApi(userId, apiBaseUrl) });
      queryClient.invalidateQueries({ queryKey: queryKeys.dashboardAll() });
      queryClient.invalidateQueries({ queryKey: queryKeys.gatesAll() });
    },
  });
}
