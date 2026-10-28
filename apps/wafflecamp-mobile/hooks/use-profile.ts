import { queryOptions, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { TRANSPORT_MODES } from '@/constants/transport';
import { api } from '@/lib/api';
import { enqueueOfflineMutation } from '@/lib/offline/mutation-queue';
import { getIsOnline } from '@/lib/offline/network';
import { queryKeys } from '@/lib/query-keys';
import { createProfileApiWrite, executeProfileApiWrite } from '@/lib/services/profile-requests';
import { apiBaseUrl } from '@/lib/supabase';
import { useAuthStore } from '@/stores/auth-store';
import { useToastStore } from '@/stores/toast-store';
import { type MemberProfile, type PushNotificationPrefs } from '@/types/member';

export function profileQueryOptions(userId: string) {
  return queryOptions({
    queryKey: queryKeys.profileApi(userId, apiBaseUrl),
    queryFn: async (): Promise<MemberProfile> => {
      const [profile, notifications, preferences] = await Promise.all([
        api.get<MemberProfile>('/api/member/profile'),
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
  return useQuery(profileQueryOptions(userId || ''));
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

export function useUpdateCampYear() {
  return useUpdateProfile();
}

export function useUpdateProfile() {
  const queryClient = useQueryClient();
  const userId = useAuthStore((s) => s.session?.user?.id);
  const showToast = useToastStore((s) => s.showToast);

  return useMutation({
    mutationFn: async (data: Partial<MemberProfile>) => {
      if (!userId) throw new Error('Not authenticated');
      const isOnline = await getIsOnline();
      const cached = queryClient.getQueryData<MemberProfile>(
        queryKeys.profileApi(userId, apiBaseUrl),
      );
      const profile =
        (cached?.profileWriteVersion === 1 && cached.profileApiBaseUrl === apiBaseUrl
          ? cached
          : undefined) ??
        (isOnline
          ? {
              ...(await api.get<MemberProfile>('/api/member/profile')),
              profileApiBaseUrl: apiBaseUrl,
            }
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
