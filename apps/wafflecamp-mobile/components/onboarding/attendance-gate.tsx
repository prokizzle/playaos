import { Image } from 'expo-image';
import { useCallback, useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Button, useTheme } from 'react-native-paper';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useUpdateCampYear } from '@/hooks/use-profile';
import { signOut } from '@/hooks/use-sign-out';
import { logger } from '@/lib/logger';
import {
  getQueuedOfflineMutations,
  subscribeOfflineMutationQueue,
} from '@/lib/offline/mutation-queue';
import { apiBaseUrl } from '@/lib/supabase';
import { getUserErrorMessage } from '@/lib/user-error';
import { selectSessionUserIdOrEmpty } from '@/stores/auth-selectors';
import { useAuthStore } from '@/stores/auth-store';
import { useToastStore } from '@/stores/toast-store';
import type { MemberProfile } from '@/types/member';

type AttendanceResponse = 'attending' | 'not_attending' | 'undecided';

interface AttendanceGateProps {
  name?: string;
  profile?: Pick<MemberProfile, 'id' | 'profileYear' | 'profileBackend'>;
}

export function AttendanceGate({ name, profile }: AttendanceGateProps) {
  const theme = useTheme();
  const updateCampYear = useUpdateCampYear();
  const showToast = useToastStore((s) => s.showToast);
  const year = Number.isInteger(profile?.profileYear) ? profile?.profileYear : undefined;
  const userId = useAuthStore(selectSessionUserIdOrEmpty);
  const hasPendingAttendance = useCallback(
    () =>
      getQueuedOfflineMutations().some(
        (entry) =>
          entry?.kind === 'profile-api-v1' &&
          entry.payload?.authUserId === userId &&
          entry.payload.profileId === profile?.id &&
          entry.payload.backend === profile?.profileBackend &&
          entry.payload.apiBaseUrl === apiBaseUrl &&
          entry.payload.year === year &&
          entry.payload.patch?.attendanceResponse !== undefined,
      ),
    [userId, profile?.id, profile?.profileBackend, year],
  );
  const [submitting, setSubmitting] = useState<AttendanceResponse | null>(null);
  const [queued, setQueued] = useState(hasPendingAttendance);
  const [isSigningOut, setIsSigningOut] = useState(false);

  useEffect(() => {
    const sync = () => setQueued(hasPendingAttendance());
    sync();
    return subscribeOfflineMutationQueue(sync);
  }, [hasPendingAttendance]);

  async function handleSignOut() {
    if (isSigningOut) return;
    setIsSigningOut(true);
    try {
      await signOut();
    } catch (err: unknown) {
      logger.captureException(err, { context: 'attendance-gate-sign-out' });
    } finally {
      setIsSigningOut(false);
    }
  }

  async function handleResponse(response: AttendanceResponse) {
    if (submitting !== null || queued || year === undefined) return;
    setSubmitting(response);
    try {
      const result = await updateCampYear.mutateAsync({ attendanceResponse: response });
      if (result.queued) setQueued(true);
    } catch (e: unknown) {
      showToast(
        'error',
        getUserErrorMessage(e, 'attendance-confirm', 'Failed to save response. Please try again.'),
      );
    } finally {
      setSubmitting(null);
    }
  }

  return (
    <SafeAreaView style={[styles.screen, { backgroundColor: theme.colors.background }]}>
      <View style={styles.center}>
        <Image
          source={require('@/assets/images/camp/cat-crowd.png')}
          style={{ width: 200, height: 200 }}
          contentFit="contain"
        />

        <Text style={[styles.title, { color: theme.colors.onBackground }]}>
          Welcome back, {name || 'Camper'}!
        </Text>

        <Text style={[styles.subtitle, { color: theme.colors.onSurfaceVariant }]}>
          {year === undefined
            ? 'We couldn’t load the camp year. Refresh your account before responding.'
            : `Before we get started, we need to know — are you joining us for Waffles & House ${year}?`}
        </Text>

        <View style={styles.btnWrap}>
          <Button
            mode="contained"
            onPress={() => handleResponse('attending')}
            loading={submitting === 'attending'}
            disabled={submitting !== null || queued || year === undefined}
          >
            Yes, I'm attending!
          </Button>

          <View style={styles.gap} />

          <Button
            mode="outlined"
            onPress={() => handleResponse('not_attending')}
            loading={submitting === 'not_attending'}
            disabled={submitting !== null || queued || year === undefined}
          >
            Not this year
          </Button>

          <View style={styles.gap} />

          <Button
            mode="text"
            onPress={() => handleResponse('undecided')}
            loading={submitting === 'undecided'}
            disabled={submitting !== null || queued || year === undefined}
          >
            I'm not sure yet
          </Button>
        </View>

        <Text style={[styles.hint, { color: theme.colors.onSurfaceVariant }]}>
          {queued
            ? 'Your response is queued. It will sync when you’re online.'
            : 'You can update this later in your profile settings.'}
        </Text>

        <Button
          mode="text"
          onPress={handleSignOut}
          loading={isSigningOut}
          disabled={isSigningOut}
          textColor={theme.colors.onSurfaceVariant}
          style={styles.signOutBtn}
        >
          Sign out
        </Button>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
  },
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 24,
  },
  title: {
    fontSize: 34,
    lineHeight: 41,
    fontWeight: '700',
    textAlign: 'center',
    marginTop: 24,
  },
  subtitle: {
    fontSize: 15,
    lineHeight: 20,
    textAlign: 'center',
    marginTop: 8,
  },
  btnWrap: {
    width: '100%',
    marginTop: 24,
  },
  gap: {
    height: 12,
  },
  hint: {
    fontSize: 11,
    lineHeight: 13,
    fontWeight: '500',
    textAlign: 'center',
    marginTop: 12,
  },
  signOutBtn: {
    marginTop: 16,
  },
});
