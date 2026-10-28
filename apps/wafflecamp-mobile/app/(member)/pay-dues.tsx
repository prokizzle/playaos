import { useQueryClient } from '@tanstack/react-query';
import { useFocusEffect, useNavigation } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { ActivityIndicator, Button, Dialog, Portal, Text, useTheme } from 'react-native-paper';
import { SafeAreaView } from 'react-native-safe-area-context';
import { ConfirmationStep } from '@/components/dues/confirmation-step';
import { OverviewStep } from '@/components/dues/overview-step';
import { PayDuesUnavailable } from '@/components/dues/pay-dues-unavailable';
import { PaymentStep } from '@/components/dues/payment-step';
import { SelectTierStep } from '@/components/dues/select-tier-step';
import { TierIntroStep } from '@/components/dues/tier-intro-step';
import { usePayDuesData } from '@/hooks/use-pay-dues-data';
import { usePayDuesRealtime } from '@/hooks/use-pay-dues-realtime';
import { getDuesTierKey, resolveWidgetId } from '@/lib/givebutter-widgets';
import {
  type DuesWizardStep,
  duesWizardMachine,
  indexToStep,
  stepToIndex,
  WIZARD_STEP_ORDER,
} from '@/lib/state-machines/dues-wizard';
import { useAuthStore } from '@/stores/auth-store';
import { usePayDuesStore, usePayDuesTier } from '@/stores/pay-dues-store';

const STEPS = [
  { label: 'Overview' },
  { label: 'About Tiers' },
  { label: 'Select Tier' },
  { label: 'Payment' },
  { label: 'Confirmation' },
] as const;

export default function PayDuesScreen() {
  const userId = useAuthStore((s) => s.session?.user?.id);
  const queryClient = useQueryClient();
  const { data, isLoading, error, refetch } = usePayDuesData();
  usePayDuesRealtime(data?.backend === 'legacy' && !error ? (userId ?? null) : null, queryClient);

  // Refetch when user returns from checkout (browser) so payment status updates
  useFocusEffect(
    useCallback(() => {
      refetch();
    }, [refetch]),
  );

  const { selectedTier, onTierChange, isPending } = usePayDuesTier();
  const setInitialTier = usePayDuesStore((s) => s.setInitialTier);
  const setMinTier = usePayDuesStore((s) => s.setMinTier);
  const setUserId = usePayDuesStore((s) => s.setUserId);
  const theme = useTheme();

  const [activeIndex, setActiveIndex] = useState(0);
  const navigation = useNavigation();
  const [showLeaveDialog, setShowLeaveDialog] = useState(false);
  const pendingAction = useRef<any>(null);

  // Initialize Zustand store from server state
  useEffect(() => {
    if (userId) setUserId(userId);
  }, [userId, setUserId]);

  useEffect(() => {
    if (data?.initialTier) setInitialTier(data.initialTier);
  }, [data?.initialTier, setInitialTier]);

  useEffect(() => {
    setMinTier(data?.minTier ?? null);
  }, [data?.minTier, setMinTier]);

  const hasPaidBaseDues = data?.hasPaidBaseDues ?? false;
  const widgets = data?.widgets ?? [];
  const scholarship = data?.scholarship ?? null;
  const widgetId = resolveWidgetId(widgets, 'dues', getDuesTierKey(selectedTier));
  const minTierReason = data?.minTier
    ? 'Your transport mode (air travel) requires a minimum Supporter tier.'
    : undefined;

  // Wizard navigation via state machine (paymentVerified = backend says base dues paid)
  const currentStep = indexToStep(activeIndex);
  const wizardCtx = useMemo(
    () => ({
      hasPaidBaseDues,
      tierSelected: !!selectedTier,
      paymentVerified: hasPaidBaseDues,
    }),
    [hasPaidBaseDues, selectedTier],
  );

  const nextStep = useMemo<DuesWizardStep | null>(() => {
    const idx = WIZARD_STEP_ORDER.findIndex(
      (s, i) => i > activeIndex && duesWizardMachine.canTransition(currentStep, s, wizardCtx),
    );
    return idx >= 0 ? WIZARD_STEP_ORDER[idx] : null;
  }, [activeIndex, currentStep, wizardCtx]);

  const prevStep = useMemo<DuesWizardStep | null>(() => {
    for (let i = activeIndex - 1; i >= 0; i--) {
      if (duesWizardMachine.canTransition(currentStep, WIZARD_STEP_ORDER[i], wizardCtx)) {
        return WIZARD_STEP_ORDER[i];
      }
    }
    return null;
  }, [activeIndex, currentStep, wizardCtx]);

  const goNext = useCallback(() => {
    if (nextStep) setActiveIndex(stepToIndex(nextStep));
  }, [nextStep]);

  const goBack = useCallback(() => {
    if (prevStep) setActiveIndex(stepToIndex(prevStep));
  }, [prevStep]);

  const isLeavingRef = useRef(false);

  useEffect(() => {
    if (currentStep !== 'payment') return;
    isLeavingRef.current = false;

    const unsubscribe = navigation.addListener('beforeRemove', (e: any) => {
      if (isLeavingRef.current) return;
      e.preventDefault();
      pendingAction.current = e.data.action;
      setShowLeaveDialog(true);
    });

    return unsubscribe;
  }, [currentStep, navigation]);

  const handleStay = useCallback(() => {
    setShowLeaveDialog(false);
    pendingAction.current = null;
  }, []);

  const handleLeave = useCallback(() => {
    setShowLeaveDialog(false);
    isLeavingRef.current = true;
    if (pendingAction.current) {
      navigation.dispatch(pendingAction.current);
      pendingAction.current = null;
    }
  }, [navigation]);

  // Dismiss dialog if wizard auto-advances away from payment (e.g. Realtime confirms payment)
  useEffect(() => {
    if (currentStep !== 'payment' && showLeaveDialog) {
      setShowLeaveDialog(false);
      pendingAction.current = null;
    }
  }, [currentStep, showLeaveDialog]);

  if (isLoading) {
    return (
      <SafeAreaView
        style={[styles.container, { backgroundColor: theme.colors.background }]}
        edges={['bottom']}
      >
        <View style={styles.center}>
          <ActivityIndicator size="large" />
        </View>
      </SafeAreaView>
    );
  }

  if (error || !data) {
    return (
      <PayDuesUnavailable
        error={error}
        onRetry={() => {
          void refetch();
        }}
      />
    );
  }

  return (
    <SafeAreaView
      style={[styles.container, { backgroundColor: theme.colors.background }]}
      edges={['bottom']}
    >
      {/* Step indicator */}
      <View style={[styles.stepIndicator, { borderBottomColor: theme.colors.outlineVariant }]}>
        {STEPS.map((step, i) => {
          const isActive = i === activeIndex;
          const isCompleted = i < activeIndex;
          return (
            <View key={step.label} style={styles.stepItem}>
              <View
                style={[
                  styles.stepDot,
                  {
                    backgroundColor: isActive
                      ? theme.colors.primary
                      : isCompleted
                        ? theme.colors.primary
                        : theme.colors.surfaceVariant,
                  },
                ]}
              >
                <Text
                  variant="labelSmall"
                  style={{
                    color:
                      isActive || isCompleted
                        ? theme.colors.onPrimary
                        : theme.colors.onSurfaceVariant,
                  }}
                >
                  {isCompleted ? '\u2713' : String(i + 1)}
                </Text>
              </View>
              <Text
                variant="labelSmall"
                style={{
                  color: isActive ? theme.colors.primary : theme.colors.onSurfaceVariant,
                  textAlign: 'center',
                }}
              >
                {step.label}
              </Text>
            </View>
          );
        })}
      </View>

      {/* Content area */}
      <ScrollView contentContainerStyle={styles.content} contentInsetAdjustmentBehavior="automatic">
        {activeIndex === 0 && <OverviewStep hasPaidBaseDues={hasPaidBaseDues} />}

        {activeIndex === 1 && <TierIntroStep />}

        {activeIndex === 2 && (
          <SelectTierStep
            selectedTier={selectedTier}
            onTierChange={onTierChange}
            minTier={data?.minTier}
            minTierReason={minTierReason}
            isPending={isPending}
            transportMode={data?.transportMode}
          />
        )}

        {activeIndex === 3 && <PaymentStep widgetId={widgetId} scholarship={scholarship} />}

        {activeIndex === 4 && <ConfirmationStep selectedTier={selectedTier} />}
      </ScrollView>

      {/* Navigation buttons */}
      <View style={[styles.navBar, { borderTopColor: theme.colors.outlineVariant }]}>
        {prevStep && (
          <Button mode="outlined" onPress={goBack}>
            Back
          </Button>
        )}
        <View style={styles.navSpacer} />
        {nextStep && (
          <Button mode="contained" onPress={goNext}>
            Next
          </Button>
        )}
      </View>
      <Portal>
        <Dialog visible={showLeaveDialog} onDismiss={handleStay}>
          <Dialog.Title>Leave payment?</Dialog.Title>
          <Dialog.Content>
            <Text variant="bodyMedium">
              Your payment progress may be lost. Are you sure you want to leave?
            </Text>
          </Dialog.Content>
          <Dialog.Actions>
            <Button onPress={handleStay}>Stay</Button>
            <Button onPress={handleLeave}>Leave</Button>
          </Dialog.Actions>
        </Dialog>
      </Portal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  center: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  stepIndicator: {
    flexDirection: 'row',
    justifyContent: 'space-around',
    paddingVertical: 12,
    paddingHorizontal: 8,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  stepItem: {
    alignItems: 'center',
    gap: 4,
    flex: 1,
  },
  stepDot: {
    width: 24,
    height: 24,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  content: {
    padding: 16,
    gap: 12,
    paddingBottom: 48,
  },
  navBar: {
    flexDirection: 'row',
    padding: 16,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  navSpacer: {
    flex: 1,
  },
});
