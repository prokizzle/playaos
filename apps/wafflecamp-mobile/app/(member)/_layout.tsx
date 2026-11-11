import Constants from 'expo-constants';
import { Redirect, router, Stack } from 'expo-router';
import * as StoreReview from 'expo-store-review';
import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { ActivityIndicator, Appbar, Button, Dialog, Portal, Text } from 'react-native-paper';
import { ErrorBoundary } from '@/components/error-boundary';
import { EventPickerDialog } from '@/components/member/event-picker-dialog';
import { AttendanceGate } from '@/components/onboarding/attendance-gate';
import { DocumentSigningGate } from '@/components/onboarding/document-signing-gate';
import { ProfileCompletionGate } from '@/components/onboarding/profile-completion-gate';
import { useOnboardingStatus } from '@/hooks/use-onboarding-status';
import { signOut } from '@/hooks/use-sign-out';
import { logger } from '@/lib/logger';
import { isSyncStoragePersistent, syncStorage } from '@/lib/mmkv-storage';
import { useAuthStore } from '@/stores/auth-store';

type OnboardingStatus = ReturnType<typeof useOnboardingStatus>;

function OnboardingGateRouter({
  currentGate,
  isLoading,
  isError,
  unsignedDocs,
  missingFields,
  requiredFields,
  profile,
}: OnboardingStatus) {
  const [isSigningOut, setIsSigningOut] = useState(false);

  async function handleSignOut() {
    if (isSigningOut) return;
    setIsSigningOut(true);
    try {
      await signOut();
    } catch (err: unknown) {
      logger.captureException(err, { context: 'member-onboarding-status-sign-out' });
    } finally {
      setIsSigningOut(false);
    }
  }

  if (isLoading) {
    return (
      <View style={styles.center}>
        <ActivityIndicator size="large" />
      </View>
    );
  }

  if (isError) {
    return (
      <View style={styles.center}>
        <Text variant="bodyLarge" style={styles.errorText}>
          Unable to load your account. Please try again.
        </Text>
        <Button mode="contained" onPress={() => router.replace('/')}>
          Retry
        </Button>
        <Button
          mode="text"
          onPress={handleSignOut}
          loading={isSigningOut}
          disabled={isSigningOut}
          style={styles.signOutBtn}
        >
          Sign out
        </Button>
      </View>
    );
  }

  switch (currentGate) {
    case 'attendance':
      return <AttendanceGate name={profile?.name} profile={profile} />;
    case 'documents':
      return <DocumentSigningGate unsignedDocs={unsignedDocs} />;
    case 'profile':
      return (
        <ProfileCompletionGate
          missingFields={missingFields}
          requiredFields={requiredFields}
          profile={profile}
        />
      );
    default:
      return null;
  }
}

function MemberStack() {
  return (
    <Stack screenOptions={{ headerShown: false }}>
      <Stack.Screen name="index" />
      <Stack.Screen
        name="member/[id]"
        options={{
          headerShown: true,
          header: () => (
            <Appbar.Header>
              <Appbar.BackAction onPress={() => router.back()} />
              <Appbar.Content title="Member" />
            </Appbar.Header>
          ),
        }}
      />
      <Stack.Screen name="profile" />
      <Stack.Screen name="settings" />
      <Stack.Screen
        name="documents"
        options={{
          headerShown: true,
          header: () => (
            <Appbar.Header>
              <Appbar.BackAction onPress={() => router.back()} />
              <Appbar.Content title="Documents" />
            </Appbar.Header>
          ),
        }}
      />
      <Stack.Screen
        name="payments"
        options={{
          headerShown: true,
          header: () => (
            <Appbar.Header>
              <Appbar.BackAction onPress={() => router.back()} />
              <Appbar.Content title="Payments" />
            </Appbar.Header>
          ),
        }}
      />
      <Stack.Screen
        name="pay-dues"
        options={{
          headerShown: true,
          header: () => (
            <Appbar.Header>
              <Appbar.BackAction onPress={() => router.back()} />
              <Appbar.Content title="Camp Dues" />
            </Appbar.Header>
          ),
        }}
      />
      <Stack.Screen
        name="inbox"
        options={{
          presentation: 'modal',
          headerShown: true,
          header: () => (
            <Appbar.Header>
              <Appbar.Content title="Notifications" />
              <Appbar.Action icon="close" onPress={() => router.back()} />
            </Appbar.Header>
          ),
        }}
      />
      <Stack.Screen name="camp-info" options={{ headerShown: false }} />
      <Stack.Screen name="shelter" />
      <Stack.Screen
        name="bikes"
        options={{
          headerShown: true,
          header: () => (
            <Appbar.Header>
              <Appbar.BackAction onPress={() => router.back()} />
              <Appbar.Content title="Bike Rentals" />
            </Appbar.Header>
          ),
        }}
      />
      <Stack.Screen
        name="readiness"
        options={{
          headerShown: true,
          header: () => (
            <Appbar.Header>
              <Appbar.BackAction onPress={() => router.back()} />
              <Appbar.Content title="Camp Readiness" />
            </Appbar.Header>
          ),
        }}
      />
      <Stack.Screen name="onboarding" />
      <Stack.Screen name="burn" options={{ headerShown: false }} />
    </Stack>
  );
}

function MemberReviewPrompt({ enabled }: { enabled: boolean }) {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    if (!enabled) return;

    let cancelled = false;
    const timer = setTimeout(() => {
      void (async () => {
        try {
          const version = Constants.expoConfig?.version ?? 'unknown';
          const storageKey = `review-prompt-shown:${version}`;
          if (
            !isSyncStoragePersistent(syncStorage) ||
            syncStorage.getItem(storageKey) ||
            !(await StoreReview.isAvailableAsync())
          ) {
            return;
          }
          if (cancelled) return;
          syncStorage.setItem(storageKey, '1');
          setVisible(true);
        } catch (error) {
          logger.captureException(error, { context: 'review-prompt-check' });
        }
      })();
    }, 2000);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [enabled]);

  async function handleRate() {
    setVisible(false);
    try {
      await StoreReview.requestReview();
    } catch (error) {
      logger.captureException(error, { context: 'request-store-review' });
    }
  }

  return (
    <Portal>
      <Dialog visible={visible} onDismiss={() => setVisible(false)}>
        <Dialog.Title>Enjoying Waffles & House?</Dialog.Title>
        <Dialog.Content>
          <Text>
            A quick rating helps other Burners discover our camp and helps us keep the app useful.
          </Text>
        </Dialog.Content>
        <Dialog.Actions>
          <Button onPress={() => setVisible(false)}>Not now</Button>
          <Button onPress={handleRate}>Rate the app</Button>
        </Dialog.Actions>
      </Dialog>
    </Portal>
  );
}

export default function MemberLayout() {
  const { session, role, isLoading, roleError } = useAuthStore();
  if (isLoading || roleError) {
    return (
      <View style={styles.center}>
        <ActivityIndicator size="large" />
      </View>
    );
  }
  if (!session) return <Redirect href="/(auth)/welcome" />;
  if (role === 'applicant') return <Redirect href="/(applicant)/status" />;
  if (role !== 'member' && role !== 'admin') return <Redirect href="/(applicant)/application" />;
  return <AuthorizedMemberLayout role={role} />;
}

function AuthorizedMemberLayout({ role }: { role: 'member' | 'admin' }) {
  const onboardingStatus = useOnboardingStatus();
  const { currentGate, isLoading, isError } = onboardingStatus;
  const bypassGates = role === 'admin';

  const showGate = !bypassGates && (isLoading || isError || currentGate !== 'complete');

  return (
    <View style={styles.flex}>
      <ErrorBoundary>
        {showGate ? <OnboardingGateRouter {...onboardingStatus} /> : <MemberStack />}
      </ErrorBoundary>
      <EventPickerDialog />
      <MemberReviewPrompt
        enabled={
          !isLoading &&
          !isError &&
          currentGate === 'complete' &&
          (role === 'member' || role === 'admin')
        }
      />
    </View>
  );
}

const styles = StyleSheet.create({
  flex: {
    flex: 1,
  },
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
  errorText: {
    textAlign: 'center',
    marginBottom: 16,
  },
  signOutBtn: {
    marginTop: 8,
  },
});
