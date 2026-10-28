import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Checkbox, Text, useTheme } from 'react-native-paper';
import ReviewSummary from '@/components/applicant/application/review-summary';
import TenPrinciplesModal from '@/components/applicant/ten-principles-modal';
import StepCard from '@/components/forms/StepCard';
import { STEP_COPY } from '@/lib/content/applicant-copy';
import type { ApplicationDraftRequest } from '@/types/application';

export interface StepReviewProps {
  formData: Partial<ApplicationDraftRequest>;
  agreesToPrinciples: boolean;
  onEditStep: (stepIndex: number) => void;
  onChange: (field: string, value: boolean) => void;
}

export default function StepReview({
  formData,
  agreesToPrinciples,
  onEditStep,
  onChange,
}: StepReviewProps) {
  const theme = useTheme();
  const [tpOpen, setTpOpen] = useState(false);
  const copy = STEP_COPY.review;

  return (
    <>
      <StepCard icon={copy.icon} title={copy.title} subtitle={copy.subtitle}>
        <ReviewSummary formData={formData} onEditStep={onEditStep} />
      </StepCard>
      <View
        style={[styles.agreeRow, { borderColor: theme.colors.outlineVariant }]}
        testID="agree-principles-row"
      >
        <Checkbox
          status={agreesToPrinciples ? 'checked' : 'unchecked'}
          onPress={() => onChange('agreesToPrinciples', !agreesToPrinciples)}
        />
        <Text variant="bodyMedium" style={[styles.agreeText, { color: theme.colors.onSurface }]}>
          I agree to follow the{' '}
          <Text
            onPress={() => setTpOpen(true)}
            style={{ color: theme.colors.primary, textDecorationLine: 'underline' }}
            accessibilityRole="button"
            accessibilityLabel="Open 10 Principles"
            testID="open-ten-principles"
          >
            10 Principles
          </Text>
          .
        </Text>
      </View>
      <TenPrinciplesModal visible={tpOpen} onDismiss={() => setTpOpen(false)} />
    </>
  );
}

const styles = StyleSheet.create({
  agreeRow: {
    marginTop: 12,
    padding: 12,
    borderRadius: 12,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  agreeText: { flex: 1 },
});
