"use client";

import { useEffect, useMemo, useRef, useState } from "react";

import type { ApplicationCreatePayload } from "@playaos/api-client";
import { applicationSchema } from "@playaos/api-client/schemas";

import {
  defaultCommitmentValue,
  type FormState,
  initialState,
  STEP_SCHEMAS,
  TOTAL_STEPS,
  themeToStyle,
  validateCommitment,
} from "./application-form/form-state.js";
import { ApplicationFormSteps } from "./application-form/steps.js";
import type { ApplicationFormProps } from "./application-form/types.js";
import { applicationFormCss } from "./application-form-css.js";
import { useApplicationSubmit } from "./hooks/use-application-submit.js";
import { useCommitments } from "./hooks/use-commitments.js";
import { injectStyle } from "./inject-style.js";

injectStyle(applicationFormCss, "playaos-application-form-styles");

export type { ApplicationFormProps, ApplicationFormTheme } from "./application-form/types.js";

export function ApplicationForm({
  orgId,
  onSubmitted,
  theme,
  referralCode = "",
  acknowledgmentContent,
  eventId,
  accessToken,
  className,
}: ApplicationFormProps) {
  const [step, setStep] = useState(0);
  const [values, setValues] = useState<FormState>(() => initialState(referralCode));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [submitted, setSubmitted] = useState(false);
  // One unpredictable key per set of answers, reused on retry, so the server replays a submit it
  // already accepted instead of creating a second applicant (playa-0i3qp.11.76). The server answers
  // a reused key with different answers with 409 submission_conflict, so edited answers after a
  // failed attempt get a fresh key.
  const submission = useRef<{ id: string; lastSentAnswers: string | null }>({ id: "", lastSentAnswers: null });

  const submit = useApplicationSubmit({ accessToken });
  const rootStyle = useMemo(() => themeToStyle(theme), [theme]);

  const commitmentsQuery = useCommitments({ eventId });
  const commitmentDefs = useMemo(() => commitmentsQuery.data ?? [], [commitmentsQuery.data]);

  // Seed a default for each commitment once the definitions load, so step 4 renders
  // controlled inputs and the submit payload always carries a value per active commitment.
  useEffect(() => {
    if (commitmentDefs.length === 0) return;
    setValues((prev) => {
      let changed = false;
      const next = { ...prev.commitments };
      for (const def of commitmentDefs) {
        if (!(def.id in next)) {
          next[def.id] = defaultCommitmentValue(def);
          changed = true;
        }
      }
      return changed ? { ...prev, commitments: next } : prev;
    });
  }, [commitmentDefs]);

  function set<K extends keyof FormState>(key: K, value: FormState[K]) {
    setValues((prev) => ({ ...prev, [key]: value }));
  }

  function setCommitment(id: string, value: number | boolean) {
    setValues((prev) => ({ ...prev, commitments: { ...prev.commitments, [id]: value } }));
  }

  function collectErrors(issues: { path: PropertyKey[]; message: string }[]): Record<string, string> {
    const next: Record<string, string> = {};
    for (const issue of issues) {
      const path = issue.path.join(".");
      if (!next[path]) next[path] = issue.message;
    }
    return next;
  }

  function validateStep(target: number): boolean {
    const result = STEP_SCHEMAS[target].safeParse(values);
    const nextErrors: Record<string, string> = result.success ? {} : collectErrors(result.error.issues);
    // Commitments live on step 4 and are validated against the live definitions
    // (bounds + type) — they can't be expressed statically in step4Schema.
    if (target === 4) {
      // Don't let the applicant leave step 4 before the definitions resolve — otherwise
      // commitment_values could submit empty even for a required commitment.
      if (commitmentsQuery.isLoading) {
        setErrors(nextErrors);
        return false;
      }
      for (const def of commitmentDefs) {
        const error = validateCommitment(def, values.commitments[def.id]);
        if (error) nextErrors[`commitments.${def.id}`] = error;
      }
    }
    setErrors(nextErrors);
    return Object.keys(nextErrors).length === 0;
  }

  function handleSubmit() {
    const parsed = applicationSchema.safeParse(values);
    if (!parsed.success) {
      setErrors(collectErrors(parsed.error.issues));
      return;
    }
    // mutate (not mutateAsync) so a rejection lands in submit.error/isError for the
    // alert instead of becoming an unhandled promise rejection.
    // The server hashes event_id into the receipt, so the retry key must cover it: the same answers
    // sent to another event are a new submission, not a retry of the first.
    const payload: ApplicationCreatePayload = {
      ...(parsed.data as ApplicationCreatePayload),
      ...(eventId ? { event_id: eventId } : {}),
    };
    const answers = JSON.stringify(payload);
    if (submission.current.id === "" || answers !== submission.current.lastSentAnswers) {
      submission.current = { id: crypto.randomUUID(), lastSentAnswers: answers };
    }
    submit.mutate(
      { ...payload, submission_id: submission.current.id },
      {
        onSuccess: (result) => {
          setSubmitted(true);
          onSubmitted?.(result);
        },
      },
    );
  }

  function handleNext() {
    if (!validateStep(step)) return;
    if (step === TOTAL_STEPS - 1) {
      handleSubmit();
    } else {
      setStep((s) => s + 1);
    }
  }

  function handleBack() {
    setErrors({});
    setStep((s) => Math.max(0, s - 1));
  }

  if (submitted) {
    return (
      <div className={`playaos-af${className ? ` ${className}` : ""}`} style={rootStyle} data-org-id={orgId}>
        <div className="playaos-af__success">
          <h2 className="playaos-af__success-title">Application submitted</h2>
          <p className="playaos-af__success-body">Thanks for applying — the camp will be in touch.</p>
        </div>
      </div>
    );
  }

  return (
    <div className={`playaos-af${className ? ` ${className}` : ""}`} style={rootStyle} data-org-id={orgId}>
      <div
        className="playaos-af__progress"
        role="progressbar"
        aria-label="Application progress"
        aria-valuemin={0}
        aria-valuemax={TOTAL_STEPS}
        aria-valuenow={step + 1}
      >
        {Array.from({ length: TOTAL_STEPS }, (_, i) => (
          <span
            // biome-ignore lint/suspicious/noArrayIndexKey: fixed-length static progress bar
            key={i}
            className={`playaos-af__progress-step${i <= step ? " playaos-af__progress-step--done" : ""}`}
          />
        ))}
      </div>

      {submit.isError && (
        <div role="alert" className="playaos-af__alert playaos-af__alert--error">
          {submit.error?.message ?? "Something went wrong submitting your application."}
        </div>
      )}

      <ApplicationFormSteps
        step={step}
        values={values}
        errors={errors}
        set={set}
        setCommitment={setCommitment}
        acknowledgmentContent={acknowledgmentContent}
        commitmentDefs={commitmentDefs}
        commitmentsLoading={commitmentsQuery.isLoading}
      />

      <div className="playaos-af__nav">
        <button
          type="button"
          className="playaos-af__btn playaos-af__btn--ghost"
          onClick={handleBack}
          disabled={step === 0 || submit.isPending}
        >
          Back
        </button>
        <button
          type="button"
          className="playaos-af__btn playaos-af__btn--primary"
          onClick={handleNext}
          disabled={submit.isPending || (step === 4 && commitmentsQuery.isLoading)}
        >
          {step === TOTAL_STEPS - 1 ? (submit.isPending ? "Submitting…" : "Submit") : "Next"}
        </button>
      </div>
    </div>
  );
}
