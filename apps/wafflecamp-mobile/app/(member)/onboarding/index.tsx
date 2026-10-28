import { Image } from 'expo-image';
import { router } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Button, Card, useTheme } from 'react-native-paper';
import { RequirementCard } from '@/components/member/requirement-card';
import { useGates } from '@/hooks/use-gates';
import { signOut } from '@/hooks/use-sign-out';
import { logger } from '@/lib/logger';

export default function OnboardingGatesScreen() {
  const { colors } = useTheme();
  const {
    data: gates,
    isLoading: gatesLoading,
    error: gatesError,
    refetch: refetchGates,
  } = useGates();
  const [isSigningOut, setIsSigningOut] = useState(false);

  async function handleSignOut() {
    if (isSigningOut) return;
    setIsSigningOut(true);
    try {
      await signOut();
    } catch (err: unknown) {
      logger.captureException(err, { context: 'onboarding-gates-sign-out' });
    } finally {
      setIsSigningOut(false);
    }
  }

  if (gatesLoading) {
    return (
      <View style={styles.center}>
        <ActivityIndicator size="large" />
      </View>
    );
  }

  if (gatesError) {
    return (
      <View style={styles.center}>
        <Text style={{ color: colors.error, marginBottom: 12 }}>{gatesError.message}</Text>
        <Button mode="outlined" onPress={() => refetchGates()}>
          Retry
        </Button>
        <Button
          mode="text"
          onPress={handleSignOut}
          loading={isSigningOut}
          disabled={isSigningOut}
          textColor={colors.onSurfaceVariant}
          style={styles.signOutBtn}
        >
          Sign out
        </Button>
      </View>
    );
  }

  if (!gates) return null;

  const allGates = [gates.active, gates.shift, gates.shelter].filter(Boolean);
  const allComplete = gates.overallReadiness === 100;

  return (
    <ScrollView
      style={{ backgroundColor: colors.background }}
      contentContainerStyle={styles.scrollContent}
    >
      {/* Header */}
      <View style={styles.header}>
        {allComplete ? (
          <Image
            source={require('@/assets/images/camp/disco-ball.png')}
            style={{ width: 180, height: 180, marginBottom: 12 }}
            contentFit="contain"
          />
        ) : (
          <Image
            source={require('@/assets/images/camp/camp-cat.jpg')}
            style={{ width: 140, height: 140, marginBottom: 12 }}
            contentFit="contain"
          />
        )}
        <Text style={[styles.title, { color: colors.onSurface }]}>
          {allComplete ? "You're All Set!" : 'Getting Started'}
        </Text>
        <Text style={[styles.subtitle, { color: colors.outline }]}>
          {allComplete
            ? 'Your camp readiness is complete.'
            : `${gates.overallReadiness}% complete — let's finish setting up.`}
        </Text>

        {/* Progress bar */}
        <View style={[styles.progressTrack, { backgroundColor: colors.surfaceVariant }]}>
          <View
            style={[
              styles.progressFill,
              {
                width: `${gates.overallReadiness}%`,
                backgroundColor: colors.primary,
              },
            ]}
          />
        </View>
      </View>

      {/* Gate Cards */}
      {allGates.map((gate) => (
        <Card key={gate.gate} style={styles.gateCard}>
          <Card.Title
            title={gate.gate.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase())}
          />
          <Card.Content>
            {gate.message && (
              <Text style={[styles.gateMsg, { color: colors.outline }]}>{gate.message}</Text>
            )}
            {gate.requirements.map((req) => (
              <RequirementCard key={req.id} requirement={req} onComplete={() => refetchGates()} />
            ))}
          </Card.Content>
        </Card>
      ))}

      {/* Done Button */}
      {allComplete && (
        <Button
          mode="contained"
          onPress={() => router.replace('/(member)')}
          style={styles.doneButton}
        >
          Go to Dashboard
        </Button>
      )}

      <Button
        mode="text"
        onPress={handleSignOut}
        loading={isSigningOut}
        disabled={isSigningOut}
        textColor={colors.onSurfaceVariant}
        style={styles.signOutBtn}
      >
        Sign out
      </Button>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
  scrollContent: {
    padding: 16,
    gap: 12,
  },
  header: {
    paddingTop: 32,
    paddingBottom: 12,
    alignItems: 'center',
  },
  title: {
    fontSize: 34,
    lineHeight: 41,
    fontWeight: '700',
  },
  subtitle: {
    fontSize: 17,
    lineHeight: 22,
    marginTop: 8,
  },
  progressTrack: {
    height: 12,
    borderRadius: 9999,
    marginTop: 16,
    overflow: 'hidden',
    width: '100%',
  },
  progressFill: {
    height: '100%',
    borderRadius: 9999,
  },
  gateCard: {
    marginBottom: 4,
  },
  gateMsg: {
    fontSize: 13,
    lineHeight: 18,
    marginBottom: 8,
  },
  doneButton: {
    marginTop: 8,
  },
  signOutBtn: {
    marginTop: 12,
  },
});
