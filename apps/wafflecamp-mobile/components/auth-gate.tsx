import { Slot, useRouter, useSegments } from 'expo-router';
import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Button, Text, useTheme } from 'react-native-paper';

import { useAuthSession } from '@/hooks/use-auth-session';
import { useAuthSideEffects } from '@/hooks/use-auth-side-effects';
import { useRealtimeNotifications } from '@/hooks/use-realtime-notifications';
import { signOut } from '@/hooks/use-sign-out';
import { logger } from '@/lib/logger';
import { useAuthStore } from '@/stores/auth-store';

export function AuthGate() {
  const router = useRouter();
  const segments = useSegments();
  const theme = useTheme();
  const { session, role, isLoading, roleError, retryRoleResolution } = useAuthStore();
  const [isSigningOut, setIsSigningOut] = useState(false);

  async function handleSignOut() {
    if (isSigningOut) return;
    setIsSigningOut(true);
    try {
      await signOut();
    } catch (err: unknown) {
      logger.captureException(err, { context: 'auth-gate-sign-out' });
    } finally {
      setIsSigningOut(false);
    }
  }

  useAuthSession();
  useAuthSideEffects({ session, isLoading });
  useRealtimeNotifications();

  // Route based on auth state and role
  useEffect(() => {
    if (isLoading) return;

    const inAuthGroup = segments[0] === '(auth)';
    const inMemberGroup = segments[0] === '(member)';

    if (!session && !inAuthGroup) {
      // No session — send to welcome
      router.replace('/(auth)/welcome');
    } else if (session && (inAuthGroup || (inMemberGroup && role === 'applicant'))) {
      // Session restored while on auth screens — route by role
      if (role === 'admin' || role === 'member') {
        router.replace('/(member)');
      } else if (role === 'applicant') {
        router.replace('/(applicant)/status');
      } else if (!roleError) {
        // New user with no role — they've already seen apply-info/requirements
        // (those are now the unauthenticated landing), so go straight to application.
        router.replace('/(applicant)/application');
      }
    } else if (
      session &&
      !inAuthGroup &&
      segments[0] !== '(applicant)' &&
      role === 'unknown' &&
      !roleError
    ) {
      // Edge case: session exists, user is on a protected route, but role is unknown
      // and profile fetch didn't error (e.g. profile row has null role).
      // Without this guard the user sees a blank screen — no routing condition matches.
      router.replace('/(applicant)/application');
    }
  }, [session, role, isLoading, roleError, router.replace, segments[0]]);

  if (session && roleError) {
    return (
      <View style={[roleErrorStyles.container, { backgroundColor: theme.colors.background }]}>
        <Text
          variant="titleLarge"
          style={[roleErrorStyles.title, { color: theme.colors.onSurface }]}
        >
          Connection Issue
        </Text>
        <Text
          variant="bodyMedium"
          style={[roleErrorStyles.body, { color: theme.colors.onSurfaceVariant }]}
        >
          We couldn't load your account. This is usually a temporary issue.
        </Text>
        <Button
          mode="contained"
          onPress={retryRoleResolution}
          loading={isLoading}
          disabled={isLoading}
          style={roleErrorStyles.button}
          accessibilityLabel="Try again"
        >
          Try Again
        </Button>
        <Button
          mode="text"
          style={roleErrorStyles.signOutButton}
          onPress={handleSignOut}
          loading={isSigningOut}
          disabled={isSigningOut}
          textColor={theme.colors.onSurfaceVariant}
          accessibilityLabel="Sign out"
        >
          Sign out
        </Button>
      </View>
    );
  }

  return <Slot />;
}

const roleErrorStyles = StyleSheet.create({
  container: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 32,
  },
  title: {
    marginBottom: 8,
  },
  body: {
    textAlign: 'center',
    marginBottom: 24,
  },
  button: {
    minWidth: 120,
  },
  signOutButton: {
    marginTop: 16,
    minWidth: 120,
  },
});
