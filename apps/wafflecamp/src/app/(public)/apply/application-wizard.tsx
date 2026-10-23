"use client";

import { useCallback, useEffect, useState } from "react";

import { useRouter, useSearchParams } from "next/navigation";

import { useForm } from "@tanstack/react-form";

import { logError } from "@/lib/errors/logger";
import type { ApplyStep0Blok } from "@/lib/storyblok/apply-step0";
import type { ApplyStep1Blok } from "@/lib/storyblok/apply-step1";
import type { ApplyStep2Blok } from "@/lib/storyblok/apply-step2";
import type { ApplyStep3Blok } from "@/lib/storyblok/apply-step3";
import type { ApplyStep4Blok } from "@/lib/storyblok/apply-step4";
import type { ApplyStep5Blok } from "@/lib/storyblok/apply-step5";

import { getCurrentUserApplication, getReferrerByCode, saveDraft, submitApplication } from "./actions";
import { Step0Sections, Step1Sections, Step2Sections, Step3Sections, Step4Sections, Step5Sections } from "./blocks";
import {
  Step0Acknowledgment,
  Step1Contact,
  Step2Connection,
  Step3Logistics,
  Step4Participation,
  Step5About,
  WizardNavigation,
  WizardProgress,
} from "./components";
import {
  type ApplicationFormData,
  step0Schema,
  step1Schema,
  step2Schema,
  step3Schema,
  step4Schema,
  step5Schema,
} from "./schemas";

const TOTAL_STEPS = 6;

const stepSchemas = [step0Schema, step1Schema, step2Schema, step3Schema, step4Schema, step5Schema];

// Export the form type so step components can type their props
export type ApplicationWizardForm = ReturnType<typeof useApplicationForm>;

function useApplicationForm(refCode: string | null) {
  return useForm({
    defaultValues: {
      first_name: "",
      last_name: "",
      email: "",
      phone: "",
      birthday: "",
      birthday_month: "",
      birthday_day: "",
      birthday_year: "",
      hometown: "",
      referral_code: refCode || "",
      acknowledged_expectations: false,
      how_heard: "",
      burning_man_before: undefined as "yes" | "no" | undefined,
      burning_man_years: "",
      shelter_type: undefined as
        | "joining_rv"
        | "bringing_rv"
        | "shiftpod_tent"
        | "car"
        | "truck"
        | "van"
        | "unsure"
        | undefined,
      shelter_mates: "",
      ticket_status: undefined as "looking" | "have_ticket" | "unsure" | undefined,
      build_available: false,
      build_skills: "",
      strike_available: false,
      strike_help: "",
      about_yourself: "",
      agrees_to_principles: false,
      socials: "",
    } satisfies Record<string, unknown>,
    onSubmit: async () => {
      // Submission handled externally via handleSubmit
    },
  });
}

interface ApplicationWizardProps {
  step0Sections?: ApplyStep0Blok[] | null;
  step1Sections?: ApplyStep1Blok[] | null;
  step2Sections?: ApplyStep2Blok[] | null;
  step3Sections?: ApplyStep3Blok[] | null;
  step4Sections?: ApplyStep4Blok[] | null;
  step5Sections?: ApplyStep5Blok[] | null;
}

export function ApplicationWizard({
  step0Sections,
  step1Sections,
  step2Sections,
  step3Sections,
  step4Sections,
  step5Sections,
}: ApplicationWizardProps) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const refCode = searchParams.get("ref");

  const [currentStep, setCurrentStep] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isNavigating, setIsNavigating] = useState(false);
  const [saveStatus, setSaveStatus] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const [referrer, setReferrer] = useState<{ id: string; displayName: string } | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [validationErrors, setValidationErrors] = useState<Record<string, string>>({});

  const form = useApplicationForm(refCode);

  // Load draft or redirect if already submitted
  useEffect(() => {
    async function checkApplication() {
      try {
        const result = await getCurrentUserApplication();

        // If already submitted, redirect to status page
        if (result.status === "submitted") {
          router.replace("/apply/status");
          return;
        }

        if (result.email) {
          // User is logged in - set their email
          form.setFieldValue("email", result.email);

          if (result.draft) {
            // Hydrate form with saved draft data
            for (const [key, value] of Object.entries(result.draft.formData)) {
              if (value !== undefined) {
                form.setFieldValue(key as keyof ApplicationFormData, value as never);
              }
            }
            // acknowledged_expectations is not persisted to the DB, but if they
            // have a draft past step 0 they already acknowledged it in a prior session
            if (result.draft.step > 0) {
              form.setFieldValue("acknowledged_expectations", true);
            }
            setCurrentStep(result.draft.step);
          }
        }

        setIsLoading(false);
      } catch (error) {
        logError(error, { action: "ApplicationWizard.checkApplication" });
        setIsLoading(false);
      }
    }
    checkApplication();
  }, [form, router]);

  // Look up referrer from URL param
  useEffect(() => {
    async function lookupReferrer() {
      if (refCode) {
        const result = await getReferrerByCode(refCode);
        if (result) {
          setReferrer(result);
        }
      }
    }
    lookupReferrer();
  }, [refCode]);

  // Save draft on navigation (not on every input change)
  const saveCurrentStep = useCallback(
    async (targetStep?: number) => {
      const email = form.getFieldValue("email");
      if (!email || currentStep < 0) return;

      setSaveStatus("saving");
      const result = await saveDraft(email, form.state.values as ApplicationFormData, targetStep ?? currentStep);

      if (result.error) {
        logError(result.error, { action: "saveCurrentStep" });
        setSaveStatus("error");
        setError(result.error);
      } else {
        setSaveStatus("saved");
        setError(null);
      }

      // Reset to idle after 2 seconds
      setTimeout(() => setSaveStatus("idle"), 2000);
    },
    [form, currentStep],
  );

  async function validateCurrentStep(): Promise<boolean> {
    const schema = stepSchemas[currentStep];
    const data = form.state.values;

    const result = await schema.safeParseAsync(data);
    if (result.success) {
      setValidationErrors({});
      return true;
    }

    // Map Zod errors to per-field errors for display
    const errors: Record<string, string> = {};
    for (const issue of result.error.issues) {
      const path = issue.path.join(".");
      if (!errors[path]) {
        errors[path] = issue.message;
      }
    }
    setValidationErrors(errors);
    return false;
  }

  async function handleNext() {
    if (isNavigating || isSubmitting) return;

    setIsNavigating(true);
    try {
      const isValid = await validateCurrentStep();
      if (!isValid) return;

      if (currentStep === TOTAL_STEPS - 1) {
        // On the last step, submit directly — no draft save needed
        await handleSubmit();
      } else {
        // Save with the next step so resuming returns to the right place
        await saveCurrentStep(currentStep + 1);
        setCurrentStep((prev) => prev + 1);
        // Refresh server components after step 1 so the UserMenu updates with the entered name
        if (currentStep === 1) {
          router.refresh();
        }
      }
    } finally {
      setIsNavigating(false);
    }
  }

  async function handleBack() {
    if (isNavigating || isSubmitting) return;

    setIsNavigating(true);
    try {
      // Save before going back
      await saveCurrentStep();
      setValidationErrors({});
      setCurrentStep((prev) => Math.max(0, prev - 1));
    } finally {
      setIsNavigating(false);
    }
  }

  async function validateAllSteps(): Promise<number | null> {
    const data = form.state.values;
    for (let i = 0; i < TOTAL_STEPS; i++) {
      const schema = stepSchemas[i];
      const result = await schema.safeParseAsync(data);
      if (!result.success) {
        const errors: Record<string, string> = {};
        for (const issue of result.error.issues) {
          const path = issue.path.join(".");
          if (!errors[path]) {
            errors[path] = issue.message;
          }
        }
        setValidationErrors(errors);
        return i;
      }
    }
    return null;
  }

  async function handleSubmit() {
    setIsSubmitting(true);
    setError(null);

    // Validate all steps before submitting
    const failingStep = await validateAllSteps();
    if (failingStep !== null) {
      setCurrentStep(failingStep);
      setIsSubmitting(false);
      return;
    }

    const data = { ...form.state.values } as ApplicationFormData;
    if (referrer) {
      data.referral_code = refCode || "";
    }

    let result: { error?: string; success?: boolean } | undefined;
    try {
      result = await submitApplication(data);
    } catch (err) {
      logError(err, { action: "handleSubmit.submitApplication" });
      setError("Network error. Please check your connection and try again.");
      setIsSubmitting(false);
      return;
    }

    if (result?.error) {
      setError(result.error);
      setIsSubmitting(false);
      return;
    }

    router.push("/apply/submitted");
  }

  function clearReferrer() {
    setReferrer(null);
    form.setFieldValue("referral_code", "");
  }

  if (isLoading) {
    return (
      <div className="flex items-center justify-center py-12">
        <span className="loading loading-spinner loading-lg text-primary" />
      </div>
    );
  }

  return (
    <div className="w-full">
      <div className="space-y-6">
        {/* Steps indicator at top */}
        <WizardProgress currentStep={currentStep} totalSteps={TOTAL_STEPS} saveStatus={saveStatus} />

        {/* Error alert */}
        {error && (
          <div role="alert" className="alert alert-error">
            <svg
              aria-hidden="true"
              xmlns="http://www.w3.org/2000/svg"
              className="h-6 w-6 shrink-0 stroke-current"
              fill="none"
              viewBox="0 0 24 24"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth="2"
                d="M10 14l2-2m0 0l2-2m-2 2l-2-2m2 2l2 2m7-2a9 9 0 11-18 0 9 9 0 0118 0z"
              />
            </svg>
            <span>{error}</span>
          </div>
        )}

        {/* Form content */}
        <form onSubmit={(e) => e.preventDefault()}>
          {currentStep === 0 &&
            (step0Sections?.length ? (
              <Step0Sections sections={step0Sections} form={form} errors={validationErrors} />
            ) : (
              <Step0Acknowledgment form={form} errors={validationErrors} />
            ))}
          {currentStep === 1 &&
            (step1Sections?.length ? (
              <Step1Sections
                sections={step1Sections}
                form={form}
                referrer={referrer}
                onClearReferrer={clearReferrer}
                errors={validationErrors}
              />
            ) : (
              <Step1Contact form={form} referrer={referrer} onClearReferrer={clearReferrer} errors={validationErrors} />
            ))}
          {currentStep === 2 &&
            (step2Sections?.length ? (
              <Step2Sections sections={step2Sections} form={form} errors={validationErrors} />
            ) : (
              <Step2Connection form={form} errors={validationErrors} />
            ))}
          {currentStep === 3 &&
            (step3Sections?.length ? (
              <Step3Sections sections={step3Sections} form={form} errors={validationErrors} />
            ) : (
              <Step3Logistics form={form} errors={validationErrors} />
            ))}
          {currentStep === 4 &&
            (step4Sections?.length ? (
              <Step4Sections sections={step4Sections} form={form} errors={validationErrors} />
            ) : (
              <Step4Participation form={form} errors={validationErrors} />
            ))}
          {currentStep === 5 &&
            (step5Sections?.length ? (
              <Step5Sections sections={step5Sections} form={form} errors={validationErrors} />
            ) : (
              <Step5About form={form} errors={validationErrors} />
            ))}

          {/* Navigation buttons */}
          <WizardNavigation
            currentStep={currentStep}
            totalSteps={TOTAL_STEPS}
            onBack={handleBack}
            onNext={handleNext}
            isSubmitting={isSubmitting}
            isNavigating={isNavigating}
            validationErrorCount={Object.keys(validationErrors).length}
          />
        </form>
      </div>
    </div>
  );
}
