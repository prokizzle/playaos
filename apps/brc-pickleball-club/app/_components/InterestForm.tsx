"use client";

import { useActionState, useEffect, useRef, useState, type ChangeEvent } from "react";
import { useFormStatus } from "react-dom";
import { usePostHog } from "posthog-js/react";
import { sendGAEvent } from "@next/third-parties/google";
import { submitInterest } from "../actions";
import { initialInterestState, initialInterestDraft, type InterestDraft, type InterestFormState } from "../form-state";

const inputBase =
  "w-full rounded-md border bg-cream px-3 py-2.5 text-base text-court-dark placeholder:text-dust/60 focus:outline-none focus:ring-2 focus:ring-sunset focus:border-sunset transition-colors";
const inputOk = "border-court/20";
const inputErr = "border-sunset";
const labelBase = "block text-sm font-medium text-court-dark mb-1.5";
const errBase = "text-xs text-sunset mt-1";

function fieldClass(state: InterestFormState, name: string) {
  return `${inputBase} ${state.errors?.[name] ? inputErr : inputOk}`;
}

function FieldError({ state, name }: { state: InterestFormState; name: string }) {
  const err = state.errors?.[name];
  if (!err) return null;
  return (
    <p id={`${name}-error`} className={errBase}>
      {err}
    </p>
  );
}

function SubmitButton() {
  const { pending } = useFormStatus();
  return (
    <button
      type="submit"
      disabled={pending}
      className="cursor-pointer w-full sm:w-auto inline-flex items-center justify-center gap-2 rounded-md bg-sunset px-6 py-3 text-base font-semibold text-cream shadow-sm hover:bg-sunset-hover focus:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-offset-linen focus-visible:ring-sunset disabled:opacity-60 disabled:cursor-not-allowed transition-colors duration-200"
    >
      {pending ? (
        <>
          <svg className="h-4 w-4 animate-spin" viewBox="0 0 24 24" fill="none" aria-hidden="true">
            <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="3" />
            <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v3a5 5 0 00-5 5H4z" />
          </svg>
          Sending…
        </>
      ) : (
        "Submit application"
      )}
    </button>
  );
}

export function InterestForm() {
  const [state, formAction, pending] = useActionState(submitInterest, initialInterestState);
  const [draft, setDraft] = useState<InterestDraft>(() => ({ ...initialInterestDraft }));
  const [submissionId, setSubmissionId] = useState("");
  const [storageUnavailable, setStorageUnavailable] = useState(false);
  const posthog = usePostHog();
  const identified = useRef(false);
  /* eslint-disable react-hooks/set-state-in-effect -- Browser-only receipt-key hydration must follow deterministic SSR; blocked storage keeps submission disabled. */
  useEffect(() => {
    try {
      const existing = sessionStorage.getItem("brc-interest-submission");
      const id =
        existing && /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(existing)
          ? existing
          : crypto.randomUUID();
      sessionStorage.setItem("brc-interest-submission", id);
      setSubmissionId(id);
    } catch {
      setStorageUnavailable(true);
    }
  }, []);
  /* eslint-enable react-hooks/set-state-in-effect */
  function textControl(name: Exclude<keyof InterestDraft, "bikeInterest" | "principlesConsent">) {
    return {
      value: draft[name],
      onChange: (event: ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) =>
        setDraft((previous) => ({ ...previous, [name]: event.target.value })),
    };
  }
  useEffect(() => {
    if (state.status !== "success" || !state.applicationId || identified.current) return;
    identified.current = true;
    try {
      posthog?.capture("interest_form_receipt", { application_id: state.applicationId, year: state.year });
      if (state.replayed === false) sendGAEvent("event", "manual_event_SUBMIT_LEAD_FORM");
    } catch {
      /* Analytics cannot change a saved receipt. */
    }
  }, [state, posthog]);

  if (state.status === "success") {
    return (
      <div role="status" aria-live="polite" className="rounded-lg border-2 border-court/30 bg-cream p-8 text-center">
        <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-court text-cream">
          <svg
            className="h-6 w-6"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.5"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <polyline points="20 6 9 17 4 12" />
          </svg>
        </div>
        <h3 className="font-display text-2xl text-court-dark mb-2">
          {state.applicationId ? "You’re in the pile." : "Thanks for your interest."}
        </h3>
        <p className="text-court-dark/80">{state.message}</p>
        {state.applicationId && state.year !== undefined && (
          <p className="mt-3 text-sm text-court-dark/80">Saved for camp year {state.year}.</p>
        )}
      </div>
    );
  }

  return (
    <form action={formAction} onReset={(event) => event.preventDefault()} className="space-y-6" noValidate>
      <input type="hidden" name="submissionId" value={submissionId} />
      {storageUnavailable && (
        <p role="alert">
          Your browser could not retain a submission ID. Allow session storage and reload before submitting.
        </p>
      )}
      <fieldset disabled={pending || !submissionId} className="contents">
        {/* Honeypot — hidden from humans, irresistible to bots */}
        <div className="absolute -left-[9999px]" aria-hidden="true">
          <label htmlFor="website">Website</label>
          <input type="text" id="website" name="website" tabIndex={-1} autoComplete="off" />
        </div>

        <div>
          <label htmlFor="name" className={labelBase}>
            Your name <span className="text-sunset">*</span>
          </label>
          <input
            id="name"
            name="name"
            {...textControl("name")}
            type="text"
            required
            autoComplete="name"
            aria-invalid={!!state.errors?.name}
            aria-describedby={state.errors?.name ? "name-error" : undefined}
            className={fieldClass(state, "name")}
          />
          <FieldError state={state} name="name" />
        </div>

        <div>
          <label htmlFor="email" className={labelBase}>
            Email <span className="text-sunset">*</span>
          </label>
          <input
            id="email"
            name="email"
            {...textControl("email")}
            type="email"
            required
            autoComplete="email"
            aria-invalid={!!state.errors?.email}
            aria-describedby={state.errors?.email ? "email-error" : undefined}
            className={fieldClass(state, "email")}
          />
          <FieldError state={state} name="email" />
        </div>

        <div>
          <label htmlFor="city" className={labelBase}>
            Home city <span className="text-sunset">*</span>
          </label>
          <input
            id="city"
            name="city"
            {...textControl("city")}
            type="text"
            required
            placeholder="Vegas, LA, SF, Austin, somewhere else…"
            aria-invalid={!!state.errors?.city}
            aria-describedby={state.errors?.city ? "city-error" : undefined}
            className={fieldClass(state, "city")}
          />
          <FieldError state={state} name="city" />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
          <div>
            <label htmlFor="burnYears" className={labelBase}>
              Burns under your belt <span className="text-sunset">*</span>
            </label>
            <select
              id="burnYears"
              name="burnYears"
              {...textControl("burnYears")}
              required
              aria-invalid={!!state.errors?.burnYears}
              aria-describedby={state.errors?.burnYears ? "burnYears-error" : undefined}
              className={fieldClass(state, "burnYears")}
            >
              <option value="" disabled>
                Select…
              </option>
              <option value="0">First burn (virgin)</option>
              <option value="1-2">1–2 burns</option>
              <option value="3-5">3–5 burns</option>
              <option value="6-10">6–10 burns</option>
              <option value="10+">10+ burns</option>
            </select>
            <FieldError state={state} name="burnYears" />
          </div>

          <div>
            <label htmlFor="skill" className={labelBase}>
              Pickleball level <span className="text-sunset">*</span>
            </label>
            <select
              id="skill"
              name="skill"
              {...textControl("skill")}
              required
              aria-invalid={!!state.errors?.skill}
              aria-describedby={state.errors?.skill ? "skill-error" : undefined}
              className={fieldClass(state, "skill")}
            >
              <option value="" disabled>
                Select…
              </option>
              <option value="never">Never played</option>
              <option value="beginner">Beginner</option>
              <option value="3.0">3.0</option>
              <option value="3.5">3.5</option>
              <option value="4.0">4.0</option>
              <option value="4.5+">4.5+</option>
            </select>
            <FieldError state={state} name="skill" />
          </div>
        </div>

        <div>
          <label htmlFor="housing" className={labelBase}>
            Housing plan <span className="text-sunset">*</span>
          </label>
          <select
            id="housing"
            name="housing"
            {...textControl("housing")}
            required
            aria-invalid={!!state.errors?.housing}
            aria-describedby={state.errors?.housing ? "housing-error" : undefined}
            className={fieldClass(state, "housing")}
          >
            <option value="" disabled>
              Select…
            </option>
            <option value="own-rv">I have my own RV</option>
            <option value="tent">Tent / structure</option>
            <option value="shared-rv">Looking to split an RV with campmates</option>
          </select>
          <FieldError state={state} name="housing" />
        </div>

        <div className="rounded-md border border-court/20 bg-linen/50 p-4">
          <label htmlFor="bikeInterest" className="flex items-start gap-3 cursor-pointer">
            <input
              id="bikeInterest"
              name="bikeInterest"
              type="checkbox"
              value="yes"
              checked={draft.bikeInterest}
              onChange={(event) => setDraft((previous) => ({ ...previous, bikeInterest: event.target.checked }))}
              className="mt-0.5 h-4 w-4 flex-none cursor-pointer accent-sunset"
            />
            <span className="text-sm">
              <span className="font-medium text-court-dark">Do you need a bike?</span>{" "}
              <span className="text-dust">Camp has a small fleet — flag this if you don&apos;t have your own.</span>
            </span>
          </label>
        </div>

        <details className="group rounded-md border border-court/20 bg-linen/40 transition-colors hover:bg-linen/70">
          <summary className="flex cursor-pointer list-none items-center justify-between px-4 py-3 text-sm font-medium text-court-dark [&::-webkit-details-marker]:hidden">
            <span>
              Tell us more <span className="font-normal text-dust">(all optional)</span>
            </span>
            <svg
              className="h-4 w-4 flex-none text-dust transition-transform duration-200 group-open:rotate-180"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <polyline points="6 9 12 15 18 9" />
            </svg>
          </summary>
          <div className="space-y-5 border-t border-court/15 px-4 py-5">
            <div>
              <label htmlFor="playaName" className={labelBase}>
                Playa name
              </label>
              <input
                id="playaName"
                name="playaName"
                {...textControl("playaName")}
                type="text"
                autoComplete="nickname"
                className={fieldClass(state, "playaName")}
              />
            </div>

            <div>
              <label htmlFor="phone" className={labelBase}>
                Phone
              </label>
              <input
                id="phone"
                name="phone"
                {...textControl("phone")}
                type="tel"
                autoComplete="tel"
                className={fieldClass(state, "phone")}
              />
            </div>

            <div>
              <label htmlFor="contribution" className={labelBase}>
                What can you bring to camp? <span className="font-normal text-dust">(skills, art, gear, shifts)</span>
              </label>
              <textarea
                id="contribution"
                name="contribution"
                {...textControl("contribution")}
                rows={3}
                placeholder="Bartending, welding, sound, paddle clinics, art car driving, MOOP patrol…"
                className={fieldClass(state, "contribution")}
              />
            </div>

            <div>
              <label htmlFor="notes" className={labelBase}>
                Anything else we should know?
              </label>
              <textarea
                id="notes"
                name="notes"
                {...textControl("notes")}
                rows={3}
                className={fieldClass(state, "notes")}
              />
            </div>
          </div>
        </details>

        <div>
          <label htmlFor="principlesConsent" className="flex items-start gap-3 text-sm text-court-dark">
            <input
              id="principlesConsent"
              name="principlesConsent"
              type="checkbox"
              value="yes"
              required
              checked={draft.principlesConsent}
              onChange={(event) => setDraft((previous) => ({ ...previous, principlesConsent: event.target.checked }))}
              aria-invalid={!!state.errors?.principlesConsent}
              aria-describedby={state.errors?.principlesConsent ? "principlesConsent-error" : undefined}
              className="mt-0.5 h-4 w-4 flex-none accent-sunset"
            />
            <span>
              I agree to follow Burning Man’s{" "}
              <a
                href="https://burningman.org/about-us/10-principles/"
                target="_blank"
                rel="noopener noreferrer"
                className="underline"
              >
                10 Principles
              </a>
              .
            </span>
          </label>
          <FieldError state={state} name="principlesConsent" />
        </div>

        {state.status === "error" && state.message ? (
          <p
            role="alert"
            aria-live="polite"
            className="rounded-md border border-sunset/40 bg-sunset/10 px-4 py-3 text-sm text-sunset-hover"
          >
            {state.message}
          </p>
        ) : null}

        <div className="pt-2 sm:flex sm:justify-end">
          <SubmitButton />
        </div>
      </fieldset>
    </form>
  );
}
