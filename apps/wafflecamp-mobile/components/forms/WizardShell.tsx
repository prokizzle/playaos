import type { ReactNode } from 'react';
import { useState } from 'react';
import { Alert, KeyboardAvoidingView, Platform, ScrollView, StyleSheet, View } from 'react-native';
import { Button, IconButton, Menu, Text, useTheme } from 'react-native-paper';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  AUTOSAVE_LABELS,
  HEADER_MENU,
  PROGRESS_LABELS,
  STEP_COPY,
} from '@/lib/content/applicant-copy';

export interface WizardStep {
  id: string;
  label: string;
  icon: string;
}

export type AutoSaveStatus = 'idle' | 'saving' | 'saved' | 'error';

export interface WizardShellProps {
  steps: ReadonlyArray<WizardStep>;
  currentStepIndex: number;
  canAdvance: boolean;
  disabledReason?: string;
  autoSaveStatus: AutoSaveStatus;
  isFirstStep: boolean;
  isLastStep: boolean;
  isSubmitting?: boolean;
  onBack: () => void;
  onContinue: () => void;
  onSubmit: () => void;
  onSaveAndExit: () => void;
  onSignOut: () => void;
  onDeleteDraft: () => void;
  children: ReactNode;
}

export default function WizardShell(props: WizardShellProps) {
  const {
    steps,
    currentStepIndex,
    canAdvance,
    disabledReason,
    autoSaveStatus,
    isFirstStep,
    isLastStep,
    isSubmitting,
    onBack,
    onContinue,
    onSubmit,
    onSaveAndExit,
    onSignOut,
    onDeleteDraft,
    children,
  } = props;
  const theme = useTheme();
  const [menuOpen, setMenuOpen] = useState(false);
  const step = steps[currentStepIndex];
  if (!step) {
    // Invariant: caller should always pass a valid index. Render nothing rather than crash.
    return null;
  }
  const timeText =
    currentStepIndex === steps.length - 1
      ? PROGRESS_LABELS.almostDone
      : PROGRESS_LABELS.timeEstimate;

  return (
    <SafeAreaView
      style={[styles.screen, { backgroundColor: theme.colors.background }]}
      edges={['top', 'left', 'right', 'bottom']}
    >
      <View style={styles.header}>
        <View style={styles.progressBits}>
          {steps.map((s, i) => (
            <View
              key={s.id}
              style={[
                styles.bit,
                {
                  backgroundColor:
                    i < currentStepIndex
                      ? theme.colors.secondary // done → green
                      : i === currentStepIndex
                        ? theme.colors.primary // current → waffle amber
                        : theme.colors.outlineVariant, // todo → gray
                  opacity: i === currentStepIndex ? 1 : i < currentStepIndex ? 0.9 : 0.6,
                },
              ]}
            />
          ))}
        </View>
        <View style={styles.headerRow}>
          <Text variant="labelMedium" style={{ color: theme.colors.onSurfaceVariant }}>
            Step {currentStepIndex + 1} of {steps.length} · {step.label}
          </Text>
          <View style={styles.headerRight}>
            <Text variant="labelSmall" style={{ color: theme.colors.onSurfaceVariant }}>
              {timeText}
            </Text>
            <Menu
              visible={menuOpen}
              onDismiss={() => setMenuOpen(false)}
              anchor={
                <IconButton icon="dots-vertical" size={20} onPress={() => setMenuOpen(true)} />
              }
            >
              <Menu.Item
                onPress={() => {
                  setMenuOpen(false);
                  onSaveAndExit();
                }}
                title={HEADER_MENU.saveAndExit}
              />
              <Menu.Item
                onPress={() => {
                  setMenuOpen(false);
                  onSignOut();
                }}
                title={HEADER_MENU.signOut}
              />
              <Menu.Item
                onPress={() => {
                  setMenuOpen(false);
                  Alert.alert('Delete draft', HEADER_MENU.deleteDraftConfirm, [
                    { text: 'Cancel', style: 'cancel' },
                    { text: 'Delete', style: 'destructive', onPress: onDeleteDraft },
                  ]);
                }}
                title={HEADER_MENU.deleteDraft}
              />
            </Menu>
          </View>
        </View>
        {autoSaveStatus !== 'idle' && (
          <Text
            variant="labelSmall"
            style={{
              color: autoSaveStatus === 'error' ? theme.colors.error : theme.colors.outline,
              textAlign: 'right',
            }}
          >
            {AUTOSAVE_LABELS[autoSaveStatus]}
          </Text>
        )}
      </View>
      <View style={[styles.actions, { borderBottomColor: theme.colors.outlineVariant }]}>
        {!canAdvance && disabledReason && (
          <View
            style={[
              styles.disabledBanner,
              {
                backgroundColor: theme.colors.primaryContainer,
                borderColor: theme.colors.primary,
              },
            ]}
          >
            <Text variant="labelSmall" style={{ color: theme.colors.onPrimaryContainer }}>
              {disabledReason}
            </Text>
          </View>
        )}
        <View style={styles.navRow}>
          {isFirstStep ? (
            <View />
          ) : (
            <Button mode="outlined" onPress={onBack}>
              ← Back
            </Button>
          )}
          {isLastStep ? (
            <Button
              mode="contained"
              onPress={onSubmit}
              disabled={!canAdvance}
              loading={isSubmitting}
            >
              {STEP_COPY.review.submit}
            </Button>
          ) : (
            <Button mode="contained" onPress={onContinue} disabled={!canAdvance}>
              Continue →
            </Button>
          )}
        </View>
      </View>
      <KeyboardAvoidingView
        style={styles.flex1}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <ScrollView
          style={styles.flex1}
          contentContainerStyle={styles.scrollContent}
          keyboardShouldPersistTaps="handled"
        >
          {children}
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  flex1: { flex: 1 },
  header: { paddingHorizontal: 16, paddingTop: 8, paddingBottom: 12, gap: 8 },
  progressBits: { flexDirection: 'row', gap: 4 },
  bit: { flex: 1, height: 6, borderRadius: 3 },
  headerRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  headerRight: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  scrollContent: { padding: 16, gap: 12, paddingBottom: 24 },
  actions: { borderBottomWidth: 1, padding: 16, gap: 10 },
  disabledBanner: { borderRadius: 8, borderWidth: 1, borderStyle: 'dashed', padding: 8 },
  navRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
});
