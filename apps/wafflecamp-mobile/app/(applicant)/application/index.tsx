import { router } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { StyleSheet } from 'react-native';
import { ActivityIndicator, Button, Text, useTheme } from 'react-native-paper';
import { SafeAreaView } from 'react-native-safe-area-context';
import type { z } from 'zod';
import StepBackground from '@/components/applicant/application/step-background';
import { stepBackgroundSchema } from '@/components/applicant/application/step-background.schema';
import StepBasics from '@/components/applicant/application/step-basics';
import { stepBasicsSchema } from '@/components/applicant/application/step-basics.schema';
import StepCamp from '@/components/applicant/application/step-camp';
import { stepCampSchema } from '@/components/applicant/application/step-camp.schema';
import StepContribute from '@/components/applicant/application/step-contribute';
import { stepContributeSchema } from '@/components/applicant/application/step-contribute.schema';
import StepReview from '@/components/applicant/application/step-review';
import { stepReviewSchema } from '@/components/applicant/application/step-review.schema';
import StepStory from '@/components/applicant/application/step-story';
import { stepStorySchema } from '@/components/applicant/application/step-story.schema';
import WizardShell, { type WizardStep } from '@/components/forms/WizardShell';
import { useApplication, useSaveDraft, useSubmitApplication } from '@/hooks/use-application';
import {
  classifyDraftSaveError,
  getDraftSaveToastMessage,
  shouldCaptureDraftSaveError,
  useAutoSaveDraft,
} from '@/hooks/use-auto-save-draft';
import { useDeleteDraft } from '@/hooks/use-delete-draft';
import { signOut } from '@/hooks/use-sign-out';
import { useStepValidation } from '@/hooks/use-step-validation';
import { stripEmptyApplicationDraftFields } from '@/lib/application-draft-sanitize';
import { validateBirthdayInput } from '@/lib/birthday';
import { logger } from '@/lib/logger';
import { supabase } from '@/lib/supabase';
import { getUserErrorMessage } from '@/lib/user-error';
import { useToastStore } from '@/stores/toast-store';
import type { ApplicationDraftRequest, ApplicationSubmitRequest } from '@/types/application';

const STEPS: WizardStep[] = [
  { id: 'basics', label: 'Basics', icon: 'account-outline' },
  { id: 'story', label: 'Story', icon: 'pencil-outline' },
  { id: 'background', label: 'Background', icon: 'compass-outline' },
  { id: 'camp', label: 'Camp', icon: 'tent' },
  { id: 'contribute', label: 'Contribute', icon: 'hammer' },
  { id: 'review', label: 'Review', icon: 'check-circle-outline' },
];

const STEP_SCHEMAS: z.ZodTypeAny[] = [
  stepBasicsSchema,
  stepStorySchema,
  stepBackgroundSchema,
  stepCampSchema,
  stepContributeSchema,
  stepReviewSchema,
];

const PLACEHOLDER_FIRSTNAME = 'New';
const PLACEHOLDER_LASTNAME = 'User';

function schemaForStep(idx: number): z.ZodTypeAny {
  return STEP_SCHEMAS[idx] ?? stepBasicsSchema;
}

function getFirstApplicationValidationError(formData: Partial<ApplicationDraftRequest>) {
  for (let stepIndex = 0; stepIndex < STEP_SCHEMAS.length; stepIndex += 1) {
    const result = STEP_SCHEMAS[stepIndex].safeParse(formData);
    if (!result.success) {
      return {
        stepIndex,
        message: result.error.issues[0]?.message ?? 'Please complete this step.',
      };
    }
  }
  return null;
}

export default function ApplicationWizardScreen() {
  const { data: response, isLoading, error, refetch } = useApplication();
  const saveDraft = useSaveDraft();
  const submitApplication = useSubmitApplication();
  const deleteDraft = useDeleteDraft();
  const showToast = useToastStore((s) => s.showToast);
  const theme = useTheme();

  const [currentStep, setCurrentStep] = useState(0);
  const hasInitialized = useRef(false);
  const [formData, setFormData] = useState<Partial<ApplicationDraftRequest>>({
    firstName: '',
    lastName: '',
    phone: '',
    birthday: undefined,
    homeCity: '',
    howHeard: '',
    burningManBefore: '',
    shelterType: '',
    shelterMates: '',
    ticketStatus: '',
    buildAvailable: false,
    buildArrival: '',
    buildSkills: '',
    strikeAvailable: false,
    strikeDeparture: '',
    strikeHelp: '',
    aboutYourself: '',
    agreesToPrinciples: false,
  });

  // Load errors are surfaced via the inline error UI below (with retry button);
  // no toast needed — would double-notify.

  useEffect(() => {
    if (response && !hasInitialized.current) {
      hasInitialized.current = true;
      const app = response.application;
      const prof = response.profile;
      const isPlaceholder =
        prof.firstName === PLACEHOLDER_FIRSTNAME && prof.lastName === PLACEHOLDER_LASTNAME;
      const serverStep = app?.draftStep ?? 0;
      const clamped = Math.max(0, Math.min(STEPS.length - 1, serverStep));
      setCurrentStep(clamped);
      setFormData({
        firstName: isPlaceholder ? '' : (prof.firstName ?? ''),
        lastName: isPlaceholder ? '' : (prof.lastName ?? ''),
        phone: prof.phone ?? '',
        birthday: validateBirthdayInput(app?.birthday || prof.birthday || '').value,
        homeCity: prof.homeCity ?? '',
        howHeard: app?.howHeard ?? '',
        burningManBefore: app?.burningManBefore ?? '',
        shelterType: app?.shelterType ?? '',
        shelterMates: app?.shelterMates ?? '',
        ticketStatus: app?.ticketStatus ?? '',
        buildAvailable: app?.buildAvailable ?? false,
        buildArrival: app?.buildArrival ?? '',
        buildSkills: app?.buildSkills ?? '',
        strikeAvailable: app?.strikeAvailable ?? false,
        strikeDeparture: app?.strikeDeparture ?? '',
        strikeHelp: app?.strikeHelp ?? '',
        aboutYourself: app?.aboutYourself ?? '',
        agreesToPrinciples: app?.agreesToPrinciples ?? false,
      });
    }
  }, [response]);

  const stripEmptyEnums = useCallback(stripEmptyApplicationDraftFields, []);

  const { status: autoSaveStatus, cancel: cancelAutoSave } = useAutoSaveDraft({
    formData,
    saveDraft,
    hasInitialized: hasInitialized.current,
    currentStep,
    stripEmptyEnums,
  });

  const validation = useStepValidation(schemaForStep(currentStep), formData);
  const disabledReason = !validation.canAdvance ? validation.firstError : undefined;

  function updateField(field: string, value: string | boolean) {
    setFormData((prev) => ({ ...prev, [field]: value }));
  }

  async function saveDraftWithAuthRetry(payload: ApplicationDraftRequest): Promise<void> {
    try {
      await saveDraft.mutateAsync({ draft: payload });
    } catch (e) {
      if (classifyDraftSaveError(e) === 'auth') {
        const { error: refreshError } = await supabase.auth.refreshSession();
        if (!refreshError) {
          await saveDraft.mutateAsync({ draft: payload });
          return;
        }
      }
      throw e;
    }
  }

  async function handleContinue() {
    if (!validation.canAdvance) return;
    cancelAutoSave();
    try {
      const payload = stripEmptyEnums({ ...formData, draftStep: currentStep + 1 });
      await saveDraftWithAuthRetry(payload as ApplicationDraftRequest);
      setCurrentStep((p) => p + 1);
    } catch (e) {
      const kind = classifyDraftSaveError(e);
      if (shouldCaptureDraftSaveError(kind))
        logger.captureException(e, { context: 'application-continue' });
      showToast('error', getDraftSaveToastMessage(kind));
    }
  }

  async function handleSubmit() {
    const submitValidationError = getFirstApplicationValidationError(formData);
    if (submitValidationError) {
      setCurrentStep(submitValidationError.stepIndex);
      showToast('error', submitValidationError.message);
      return;
    }
    cancelAutoSave();
    try {
      const submitPayload = stripEmptyEnums({
        ...formData,
        draftStep: STEPS.length,
        firstName: formData.firstName ?? '',
        lastName: formData.lastName ?? '',
        phone: formData.phone ?? '',
        birthday: formData.birthday as string,
        aboutYourself: formData.aboutYourself ?? '',
        agreesToPrinciples: true,
      }) as ApplicationSubmitRequest;
      await submitApplication.mutateAsync(submitPayload);
      router.replace('/(applicant)/status');
    } catch {
      // useSubmitApplication.onError already surfaces the toast.
    }
  }

  async function handleDeleteDraft() {
    cancelAutoSave();
    try {
      await deleteDraft.mutateAsync();
      // AuthGate would bounce /(auth)/welcome straight to /(applicant)/status for
      // an authenticated applicant — route there directly to avoid the flicker.
      router.replace('/(applicant)/status');
    } catch (e) {
      showToast(
        'error',
        getUserErrorMessage(e, 'application-delete-draft', 'Could not delete draft'),
      );
    }
  }

  async function handleSaveAndExit() {
    cancelAutoSave();
    try {
      const payload = stripEmptyEnums({ ...formData, draftStep: currentStep });
      await saveDraftWithAuthRetry(payload as ApplicationDraftRequest);
      router.replace('/(applicant)/status');
    } catch (e) {
      const kind = classifyDraftSaveError(e);
      if (shouldCaptureDraftSaveError(kind))
        logger.captureException(e, { context: 'application-save-exit' });
      // Stay in the wizard so the user can retry.
      showToast('error', getDraftSaveToastMessage(kind));
    }
  }

  if (isLoading) {
    return (
      <SafeAreaView style={[styles.errorScreen, { backgroundColor: theme.colors.background }]}>
        <ActivityIndicator size="large" />
      </SafeAreaView>
    );
  }
  if (error) {
    return (
      <SafeAreaView style={[styles.errorScreen, { backgroundColor: theme.colors.background }]}>
        <Text
          variant="bodyMedium"
          style={{ color: theme.colors.error, textAlign: 'center', marginBottom: 12 }}
        >
          {getUserErrorMessage(error, 'application-load', 'Could not load your application.')}
        </Text>
        <Button mode="outlined" onPress={() => refetch()}>
          Try again
        </Button>
      </SafeAreaView>
    );
  }

  return (
    <WizardShell
      steps={STEPS}
      currentStepIndex={currentStep}
      canAdvance={validation.canAdvance}
      disabledReason={disabledReason}
      autoSaveStatus={autoSaveStatus}
      isFirstStep={currentStep === 0}
      isLastStep={currentStep === STEPS.length - 1}
      isSubmitting={submitApplication.isPending}
      onBack={() => setCurrentStep((p) => Math.max(0, p - 1))}
      onContinue={handleContinue}
      onSubmit={handleSubmit}
      onSaveAndExit={handleSaveAndExit}
      onSignOut={signOut}
      onDeleteDraft={handleDeleteDraft}
    >
      {currentStep === 0 && (
        <StepBasics
          firstName={formData.firstName ?? ''}
          lastName={formData.lastName ?? ''}
          phone={formData.phone ?? ''}
          birthday={formData.birthday ?? ''}
          homeCity={formData.homeCity ?? ''}
          email={response?.profile?.email ?? ''}
          onChange={updateField}
        />
      )}
      {currentStep === 1 && (
        <StepStory aboutYourself={formData.aboutYourself ?? ''} onChange={updateField} />
      )}
      {currentStep === 2 && (
        <StepBackground
          howHeard={formData.howHeard ?? ''}
          burningManBefore={formData.burningManBefore ?? ''}
          onChange={updateField}
        />
      )}
      {currentStep === 3 && (
        <StepCamp
          shelterType={formData.shelterType ?? ''}
          shelterMates={formData.shelterMates ?? ''}
          ticketStatus={formData.ticketStatus ?? ''}
          onChange={updateField}
        />
      )}
      {currentStep === 4 && (
        <StepContribute
          buildAvailable={formData.buildAvailable ?? false}
          buildArrival={formData.buildArrival ?? ''}
          buildSkills={formData.buildSkills ?? ''}
          strikeAvailable={formData.strikeAvailable ?? false}
          strikeDeparture={formData.strikeDeparture ?? ''}
          strikeHelp={formData.strikeHelp ?? ''}
          onChange={updateField}
        />
      )}
      {currentStep === 5 && (
        <StepReview
          formData={formData}
          agreesToPrinciples={formData.agreesToPrinciples ?? false}
          onEditStep={(idx) => setCurrentStep(idx)}
          onChange={updateField}
        />
      )}
    </WizardShell>
  );
}

const styles = StyleSheet.create({
  errorScreen: { flex: 1, justifyContent: 'center', alignItems: 'center', padding: 24 },
});
