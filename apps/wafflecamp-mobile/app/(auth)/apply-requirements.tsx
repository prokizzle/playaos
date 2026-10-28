import { router } from 'expo-router';
import { useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { Button, Card, Text, useTheme } from 'react-native-paper';
import { SafeAreaView } from 'react-native-safe-area-context';
import TenPrinciplesModal from '@/components/applicant/ten-principles-modal';
import ChecklistRow from '@/components/forms/ChecklistRow';
import NoticeCard from '@/components/forms/NoticeCard';
import { DUES_INFO, SHIFT_EXPECTATIONS } from '@/lib/content/camp-info';
import { S } from '@/lib/theme';
import { formatCurrency } from '@/lib/utils';
import { useAuthStore } from '@/stores/auth-store';

const BEFORE_APPLY_COPY = {
  hero: {
    title: 'Before You Apply',
    subtitle:
      'Please read and acknowledge the following expectations before starting your application.',
  },
  whatWeDo: {
    title: 'What We Do',
    body: 'We make waffles, serve drinks, and throw epic morning dance parties! Waffles & House is a participatory camp — everyone contributes to make the magic happen.',
  },
  commitments: {
    title: 'Your Commitments',
    summary: SHIFT_EXPECTATIONS.summary,
  },
  dues: {
    title: 'Camp Dues',
    body: `Camp dues are sliding scale from ${formatCurrency(DUES_INFO.minAmount)} to ${formatCurrency(DUES_INFO.maxAmount)} per person. This covers power, water, meals, and all camp infrastructure.`,
    scholarship:
      'Pay what you honestly can — if everyone does, it evens out. Scholarships are available if the base amount is out of reach.',
  },
  warning: {
    title: 'Self-Reliance Expected',
    body: 'We are looking for self-reliant campers who are excited to participate. If you are a first-time burner, please be prepared to discuss your preparation plans during the interview.',
  },
} as const;

const AUTH_BUTTON_MIN_HEIGHT = 52;

export default function ApplyRequirementsScreen() {
  const theme = useTheme();
  const session = useAuthStore((s) => s.session);
  const [tpOpen, setTpOpen] = useState(false);

  return (
    <SafeAreaView style={[styles.screen, { backgroundColor: theme.colors.background }]}>
      <ScrollView contentContainerStyle={styles.scrollContent}>
        <View style={styles.contentGap}>
          {/* Hero */}
          <Card mode="outlined">
            <Card.Content style={styles.heroContent}>
              <Text variant="headlineSmall" style={{ color: theme.colors.onSurface }}>
                {BEFORE_APPLY_COPY.hero.title}
              </Text>
              <Text variant="bodyMedium" style={{ color: theme.colors.onSurfaceVariant }}>
                {BEFORE_APPLY_COPY.hero.subtitle}
              </Text>
            </Card.Content>
          </Card>

          {/* What We Do */}
          <Card style={styles.card} mode="outlined">
            <Card.Title title={BEFORE_APPLY_COPY.whatWeDo.title} />
            <Card.Content>
              <Text variant="bodyMedium" style={{ color: theme.colors.onSurfaceVariant }}>
                {BEFORE_APPLY_COPY.whatWeDo.body}
              </Text>
            </Card.Content>
          </Card>

          {/* Commitments */}
          <Card style={styles.card} mode="outlined">
            <Card.Title title={BEFORE_APPLY_COPY.commitments.title} />
            <Card.Content>
              <Text
                variant="bodyMedium"
                style={[styles.commitmentsSummary, { color: theme.colors.onSurfaceVariant }]}
              >
                {BEFORE_APPLY_COPY.commitments.summary}
              </Text>
              {SHIFT_EXPECTATIONS.requirements.map((req) => (
                <ChecklistRow key={req.name}>
                  <Text variant="bodyMedium" style={{ color: theme.colors.onSurfaceVariant }}>
                    <Text variant="bodyMedium" style={{ fontWeight: '600' }}>
                      {req.name}
                    </Text>
                    {` — ${req.description}`}
                  </Text>
                </ChecklistRow>
              ))}
              <ChecklistRow>
                <Text variant="bodyMedium" style={{ color: theme.colors.onSurfaceVariant }}>
                  Follow the{' '}
                  <Text
                    onPress={() => setTpOpen(true)}
                    style={{
                      color: theme.colors.primary,
                      textDecorationLine: 'underline',
                    }}
                    accessibilityRole="button"
                    accessibilityLabel="Open 10 Principles"
                  >
                    10 Principles
                  </Text>
                </Text>
              </ChecklistRow>
            </Card.Content>
          </Card>

          {/* Camp Dues */}
          <Card style={styles.card} mode="outlined">
            <Card.Title title={BEFORE_APPLY_COPY.dues.title} />
            <Card.Content>
              <Text variant="bodyMedium" style={{ color: theme.colors.onSurfaceVariant }}>
                {BEFORE_APPLY_COPY.dues.body}
              </Text>
              <Text
                variant="bodyMedium"
                style={[styles.duesScholarship, { color: theme.colors.onSurfaceVariant }]}
              >
                {BEFORE_APPLY_COPY.dues.scholarship}
              </Text>
            </Card.Content>
          </Card>

          {/* Warning */}
          <NoticeCard variant="danger" title={BEFORE_APPLY_COPY.warning.title}>
            <Text variant="bodyMedium" style={{ color: theme.colors.onSurfaceVariant }}>
              {BEFORE_APPLY_COPY.warning.body}
            </Text>
          </NoticeCard>

          {/* CTA */}
          <Button
            mode="contained"
            onPress={() => {
              if (session) {
                router.push('/(applicant)/application');
              } else {
                router.push('/(auth)/sign-in');
              }
            }}
            contentStyle={styles.buttonContent}
          >
            Continue to Application
          </Button>
        </View>
      </ScrollView>
      <TenPrinciplesModal visible={tpOpen} onDismiss={() => setTpOpen(false)} />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
  },
  scrollContent: {
    padding: S.lg,
    gap: S.md,
  },
  contentGap: {
    gap: S.md,
  },
  heroContent: {
    gap: S.xs,
  },
  card: {
    marginBottom: 4,
  },
  commitmentsSummary: {
    marginBottom: S.sm,
  },
  duesScholarship: {
    marginTop: S.xs,
  },
  buttonContent: {
    minHeight: AUTH_BUTTON_MIN_HEIGHT,
  },
});
