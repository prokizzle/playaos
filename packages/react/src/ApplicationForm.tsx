"use client";

import { type CSSProperties, type ReactNode, useEffect, useId, useMemo, useState } from "react";

import type { ApplicationCreatePayload, ApplicationCreateResponse, Commitment } from "@playaos/api-client";
import {
  type ApplicationFormData,
  applicationSchema,
  step0Schema,
  step1Schema,
  step2Schema,
  step3Schema,
  step4Schema,
  step5Schema,
} from "@playaos/api-client/schemas";

import { useApplicationSubmit } from "./hooks/use-application-submit.js";
import { useCommitments } from "./hooks/use-commitments.js";

import "./application-form.css";

/** Token overrides — each maps to a `--paf-*` CSS custom property on the root. */
export interface ApplicationFormTheme {
  primary?: string;
  primaryContrast?: string;
  fg?: string;
  muted?: string;
  bg?: string;
  surface?: string;
  border?: string;
  error?: string;
  radius?: string;
  fontFamily?: string;
}

export interface ApplicationFormProps {
  /**
   * The org the application belongs to. Routing to the org's API is handled by the
   * configured `PlayaOSClient` (per-org base URL); `orgId` is forwarded for
   * analytics/telemetry and rendered as `data-org-id` on the root element.
   */
  orgId: string;
  /** Called with the API response after a successful submission. */
  onSubmitted?: (result: ApplicationCreateResponse) => void;
  /** Token-based theming via CSS custom properties — no Tailwind config required. */
  theme?: ApplicationFormTheme;
  /** Referral code to prefill on the application. */
  referralCode?: string;
  /**
   * Override the step-0 acknowledgment body with your camp's expectations copy.
   * The acknowledgment checkbox is always rendered (required by the schema).
   */
  acknowledgmentContent?: ReactNode;
  /** PlayaOS IdP JWT to submit on behalf of a known profile (otherwise anonymous). */
  accessToken?: string;
  className?: string;
}

const THEME_VARS: Record<keyof ApplicationFormTheme, string> = {
  primary: "--paf-primary",
  primaryContrast: "--paf-primary-contrast",
  fg: "--paf-fg",
  muted: "--paf-muted",
  bg: "--paf-bg",
  surface: "--paf-surface",
  border: "--paf-border",
  error: "--paf-error",
  radius: "--paf-radius",
  fontFamily: "--paf-font",
};

function themeToStyle(theme: ApplicationFormTheme | undefined): CSSProperties {
  if (!theme) return {};
  const style: Record<string, string> = {};
  for (const key of Object.keys(theme) as (keyof ApplicationFormTheme)[]) {
    const value = theme[key];
    if (value != null) style[THEME_VARS[key]] = value;
  }
  return style as CSSProperties;
}

interface FormState {
  acknowledged_expectations: boolean;
  first_name: string;
  last_name: string;
  email: string;
  phone: string;
  referral_code: string;
  socials: string;
  birthday: string;
  hometown: string;
  how_heard: string;
  burning_man_before: "yes" | "no" | "";
  burning_man_years: string;
  shelter_type: ApplicationFormData["shelter_type"] | "";
  shelter_mates: string;
  ticket_status: ApplicationFormData["ticket_status"] | "";
  build_available: boolean;
  build_skills: string;
  strike_available: boolean;
  strike_help: string;
  about_yourself: string;
  agrees_to_principles: boolean;
  /** commitmentId → value (integer or boolean per the commitment dataType). */
  commitments: Record<string, number | boolean>;
}

function initialState(referralCode: string): FormState {
  return {
    acknowledged_expectations: false,
    first_name: "",
    last_name: "",
    email: "",
    phone: "",
    referral_code: referralCode,
    socials: "",
    birthday: "",
    hometown: "",
    how_heard: "",
    burning_man_before: "",
    burning_man_years: "",
    shelter_type: "",
    shelter_mates: "",
    ticket_status: "",
    build_available: false,
    build_skills: "",
    strike_available: false,
    strike_help: "",
    about_yourself: "",
    agrees_to_principles: false,
    commitments: {},
  };
}

function defaultCommitmentValue(def: Commitment): number | boolean {
  return def.dataType === "boolean" ? false : (def.minValue ?? 0);
}

/** Bounds/type check for a single commitment value against its live definition. */
function validateCommitment(def: Commitment, value: number | boolean | undefined): string | null {
  if (def.dataType === "integer") {
    if (typeof value !== "number" || !Number.isFinite(value) || !Number.isInteger(value)) {
      return `${def.displayName} must be a whole number.`;
    }
    if (def.minValue !== null && value < def.minValue) return `${def.displayName} must be ${def.minValue} or more.`;
    if (def.maxValue !== null && value > def.maxValue) return `${def.displayName} must be ${def.maxValue} or less.`;
    return null;
  }
  if (typeof value !== "boolean") return `${def.displayName} must be selected.`;
  return null;
}

const STEP_SCHEMAS = [step0Schema, step1Schema, step2Schema, step3Schema, step4Schema, step5Schema];
const TOTAL_STEPS = STEP_SCHEMAS.length;

const SHELTER_TYPES: { value: string; label: string }[] = [
  { value: "joining_rv", label: "I'm joining an existing RV/Trailer" },
  { value: "bringing_rv", label: "I'm bringing an RV/Trailer" },
  { value: "shiftpod_tent", label: "Shiftpod / Tent" },
  { value: "car", label: "Car" },
  { value: "truck", label: "Truck" },
  { value: "van", label: "Van" },
  { value: "unsure", label: "Unsure / Don't know yet" },
];

const TICKET_OPTIONS: { value: string; label: string }[] = [
  { value: "looking", label: "I'm looking for a ticket" },
  { value: "have_ticket", label: "I have a ticket and I'm ready!" },
  { value: "unsure", label: "Unsure / Working on it" },
];

// ── Field primitives (scoped, dependency-free) ──────────────────────────────

function TextField(props: {
  id: string;
  label: ReactNode;
  type?: string;
  value: string;
  onChange: (v: string) => void;
  error?: string;
  placeholder?: string;
  helper?: string;
}) {
  const fieldId = `${useId()}-${props.id}`;
  return (
    <div className="playaos-af__field">
      <label className="playaos-af__label" htmlFor={fieldId}>
        {props.label}
      </label>
      <input
        id={fieldId}
        type={props.type ?? "text"}
        className={`playaos-af__input${props.error ? " playaos-af__input--error" : ""}`}
        value={props.value}
        placeholder={props.placeholder}
        onChange={(e) => props.onChange(e.target.value)}
      />
      {props.helper && <p className="playaos-af__helper">{props.helper}</p>}
      {props.error && <p className="playaos-af__error">{props.error}</p>}
    </div>
  );
}

function TextAreaField(props: {
  id: string;
  label: ReactNode;
  value: string;
  onChange: (v: string) => void;
  error?: string;
  placeholder?: string;
  helper?: string;
  rows?: number;
}) {
  const fieldId = `${useId()}-${props.id}`;
  return (
    <div className="playaos-af__field">
      <label className="playaos-af__label" htmlFor={fieldId}>
        {props.label}
      </label>
      <textarea
        id={fieldId}
        rows={props.rows ?? 3}
        className={`playaos-af__textarea${props.error ? " playaos-af__textarea--error" : ""}`}
        value={props.value}
        placeholder={props.placeholder}
        onChange={(e) => props.onChange(e.target.value)}
      />
      {props.helper && <p className="playaos-af__helper">{props.helper}</p>}
      {props.error && <p className="playaos-af__error">{props.error}</p>}
    </div>
  );
}

function RadioGroup<T extends string>(props: {
  name: string;
  label: ReactNode;
  options: { value: T; label: string }[];
  value: T | "";
  onChange: (v: T) => void;
  error?: string;
  inline?: boolean;
}) {
  const groupName = `${useId()}-${props.name}`;
  return (
    <fieldset className="playaos-af__field">
      <legend className="playaos-af__label">{props.label}</legend>
      <div className={`playaos-af__radio-group${props.inline ? " playaos-af__radio-group--inline" : ""}`}>
        {props.options.map((opt) => (
          <label className="playaos-af__radio" key={opt.value}>
            <input
              type="radio"
              name={groupName}
              checked={props.value === opt.value}
              onChange={() => props.onChange(opt.value)}
            />
            <span>{opt.label}</span>
          </label>
        ))}
      </div>
      {props.error && <p className="playaos-af__error">{props.error}</p>}
    </fieldset>
  );
}

// ── Component ───────────────────────────────────────────────────────────────

export function ApplicationForm({
  orgId,
  onSubmitted,
  theme,
  referralCode = "",
  acknowledgmentContent,
  accessToken,
  className,
}: ApplicationFormProps) {
  const [step, setStep] = useState(0);
  const [values, setValues] = useState<FormState>(() => initialState(referralCode));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [submitted, setSubmitted] = useState(false);

  const submit = useApplicationSubmit({ accessToken });
  const rootStyle = useMemo(() => themeToStyle(theme), [theme]);

  const commitmentsQuery = useCommitments();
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
    submit.mutate(parsed.data as ApplicationCreatePayload, {
      onSuccess: (result) => {
        setSubmitted(true);
        onSubmitted?.(result);
      },
    });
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
      <div className="playaos-af__progress" aria-hidden="true">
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

      {step === 0 && (
        <section>
          <h2 className="playaos-af__title">Before you apply</h2>
          <p className="playaos-af__subtitle">Please review and acknowledge the camp's expectations.</p>
          {acknowledgmentContent ?? (
            <div className="playaos-af__alert">
              This is a participatory camp — members are expected to contribute shifts, pay sliding-scale dues, and help
              build and strike camp. Self-reliance is expected.
            </div>
          )}
          <fieldset className="playaos-af__field" style={{ marginTop: 18 }}>
            <label className="playaos-af__checkbox">
              <input
                type="checkbox"
                checked={values.acknowledged_expectations}
                onChange={(e) => set("acknowledged_expectations", e.target.checked)}
              />
              <span>I have read and understand the participation expectations.</span>
            </label>
            {errors.acknowledged_expectations && (
              <p className="playaos-af__error">{errors.acknowledged_expectations}</p>
            )}
          </fieldset>
        </section>
      )}

      {step === 1 && (
        <section>
          <h2 className="playaos-af__title">Let's start with your info</h2>
          <p className="playaos-af__subtitle">We just need a few basics to get started.</p>
          <div className="playaos-af__grid playaos-af__grid--2">
            <TextField
              id="first_name"
              label="First Name"
              value={values.first_name}
              onChange={(v) => set("first_name", v)}
              error={errors.first_name}
            />
            <TextField
              id="last_name"
              label="Last Name"
              value={values.last_name}
              onChange={(v) => set("last_name", v)}
              error={errors.last_name}
            />
          </div>
          <TextField
            id="email"
            label="Email"
            type="email"
            value={values.email}
            onChange={(v) => set("email", v)}
            error={errors.email}
          />
          <TextField
            id="phone"
            label="Phone"
            type="tel"
            placeholder="(555) 123-4567"
            value={values.phone}
            onChange={(v) => set("phone", v)}
            error={errors.phone}
          />
          <div className="playaos-af__grid playaos-af__grid--2">
            <TextField
              id="birthday"
              label="Birthday"
              type="date"
              value={values.birthday}
              onChange={(v) => set("birthday", v)}
              error={errors.birthday}
            />
            <TextField
              id="hometown"
              label="Where are you from?"
              placeholder="e.g., Los Angeles, CA"
              value={values.hometown}
              onChange={(v) => set("hometown", v)}
              error={errors.hometown}
            />
          </div>
          <TextAreaField
            id="socials"
            label={
              <>
                Social Media <span className="playaos-af__optional">(optional)</span>
              </>
            }
            rows={2}
            placeholder="Instagram, Twitter/X, TikTok, etc."
            value={values.socials}
            onChange={(v) => set("socials", v)}
          />
        </section>
      )}

      {step === 2 && (
        <section>
          <h2 className="playaos-af__title">Your connection to us</h2>
          <p className="playaos-af__subtitle">Tell us how you found the camp.</p>
          <TextAreaField
            id="how_heard"
            label="How did you hear about us?"
            placeholder="Tell us how you found out about the camp..."
            value={values.how_heard}
            onChange={(v) => set("how_heard", v)}
            error={errors.how_heard}
          />
          <RadioGroup
            name="burning_man_before"
            label="Have you been to Burning Man before?"
            inline
            options={[
              { value: "yes", label: "Yes" },
              { value: "no", label: "No" },
            ]}
            value={values.burning_man_before}
            onChange={(v) => set("burning_man_before", v)}
            error={errors.burning_man_before}
          />
          {values.burning_man_before === "yes" && (
            <TextField
              id="burning_man_years"
              label="Which years have you attended?"
              placeholder="e.g., 2019, 2022, 2023"
              value={values.burning_man_years}
              onChange={(v) => set("burning_man_years", v)}
            />
          )}
        </section>
      )}

      {step === 3 && (
        <section>
          <h2 className="playaos-af__title">Camp logistics</h2>
          <p className="playaos-af__subtitle">How you'll be camping with us.</p>
          <RadioGroup
            name="shelter_type"
            label="Shelter Type"
            options={SHELTER_TYPES}
            value={values.shelter_type ?? ""}
            onChange={(v) => set("shelter_type", v as FormState["shelter_type"])}
            error={errors.shelter_type}
          />
          {values.shelter_type !== "" &&
            values.shelter_type !== "car" &&
            values.shelter_type !== "truck" &&
            values.shelter_type !== "van" && (
              <TextAreaField
                id="shelter_mates"
                label="Who's sharing your shelter?"
                rows={2}
                placeholder="List the names of people sharing your shelter..."
                value={values.shelter_mates}
                onChange={(v) => set("shelter_mates", v)}
                error={errors.shelter_mates}
              />
            )}
          <RadioGroup
            name="ticket_status"
            label="Ticket Status"
            options={TICKET_OPTIONS}
            value={values.ticket_status ?? ""}
            onChange={(v) => set("ticket_status", v as FormState["ticket_status"])}
            error={errors.ticket_status}
          />
        </section>
      )}

      {step === 4 && (
        <section>
          <h2 className="playaos-af__title">Build &amp; Strike</h2>
          <p className="playaos-af__subtitle">Help us build and break down camp.</p>
          <RadioGroup
            name="build_available"
            label="Can you help with build week?"
            inline
            options={[
              { value: "yes", label: "Yes" },
              { value: "no", label: "No" },
            ]}
            value={values.build_available ? "yes" : "no"}
            onChange={(v) => set("build_available", v === "yes")}
          />
          {values.build_available && (
            <TextAreaField
              id="build_skills"
              label="What skills can you contribute?"
              rows={2}
              placeholder="e.g., I'm good with power tools, cooking, organizing..."
              value={values.build_skills}
              onChange={(v) => set("build_skills", v)}
              error={errors.build_skills}
            />
          )}
          <RadioGroup
            name="strike_available"
            label="Can you help with strike/cleanup?"
            inline
            options={[
              { value: "yes", label: "Yes" },
              { value: "no", label: "No" },
            ]}
            value={values.strike_available ? "yes" : "no"}
            onChange={(v) => set("strike_available", v === "yes")}
          />
          {values.strike_available && (
            <TextAreaField
              id="strike_help"
              label="How can you help with cleanup?"
              rows={2}
              placeholder="e.g., I'm good at packing, cleaning, heavy lifting..."
              value={values.strike_help}
              onChange={(v) => set("strike_help", v)}
              error={errors.strike_help}
            />
          )}

          {commitmentsQuery.isLoading && <p className="playaos-af__helper">Loading commitments…</p>}

          {commitmentDefs.length > 0 && (
            <>
              <h3 className="playaos-af__subtitle" style={{ marginTop: 18 }}>
                Your commitments
              </h3>
              {commitmentDefs.map((def) => {
                const errorKey = `commitments.${def.id}`;
                if (def.dataType === "boolean") {
                  return (
                    <fieldset className="playaos-af__field" key={def.id}>
                      <label className="playaos-af__checkbox">
                        <input
                          type="checkbox"
                          checked={values.commitments[def.id] === true}
                          onChange={(e) => setCommitment(def.id, e.target.checked)}
                        />
                        <span>{def.displayName}</span>
                      </label>
                      {def.description && <p className="playaos-af__helper">{def.description}</p>}
                      {errors[errorKey] && <p className="playaos-af__error">{errors[errorKey]}</p>}
                    </fieldset>
                  );
                }
                const current = values.commitments[def.id];
                const intValue = typeof current === "number" ? current : (def.minValue ?? 0);
                return (
                  <div className="playaos-af__field" key={def.id}>
                    <label className="playaos-af__label" htmlFor={`commitment-${def.id}`}>
                      {def.displayName}
                    </label>
                    <input
                      id={`commitment-${def.id}`}
                      type="number"
                      className={`playaos-af__input${errors[errorKey] ? " playaos-af__input--error" : ""}`}
                      value={String(intValue)}
                      min={def.minValue ?? undefined}
                      max={def.maxValue ?? undefined}
                      step={1}
                      onChange={(e) => {
                        const raw = e.target.value;
                        if (raw === "") {
                          setCommitment(def.id, def.minValue ?? 0);
                          return;
                        }
                        const parsed = Number(raw);
                        if (Number.isFinite(parsed)) setCommitment(def.id, parsed);
                      }}
                    />
                    {def.description && <p className="playaos-af__helper">{def.description}</p>}
                    {errors[errorKey] && <p className="playaos-af__error">{errors[errorKey]}</p>}
                  </div>
                );
              })}
            </>
          )}
        </section>
      )}

      {step === 5 && (
        <section>
          <h2 className="playaos-af__title">Tell us about yourself</h2>
          <p className="playaos-af__subtitle">Our team reads every application. This helps us get to know you.</p>
          <TextAreaField
            id="about_yourself"
            label="Why do you want to join, and what will you bring?"
            rows={5}
            placeholder="A few sentences about what draws you to the playa and what you'll contribute..."
            value={values.about_yourself}
            onChange={(v) => set("about_yourself", v)}
            error={errors.about_yourself}
          />
          <fieldset className="playaos-af__field">
            <label className="playaos-af__checkbox">
              <input
                type="checkbox"
                checked={values.agrees_to_principles}
                onChange={(e) => set("agrees_to_principles", e.target.checked)}
              />
              <span>
                I have read the{" "}
                <a href="https://burningman.org/about/10-principles/" target="_blank" rel="noopener noreferrer">
                  10 Principles of Burning Man
                </a>{" "}
                and I agree to participate.
              </span>
            </label>
            {errors.agrees_to_principles && <p className="playaos-af__error">{errors.agrees_to_principles}</p>}
          </fieldset>
        </section>
      )}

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
