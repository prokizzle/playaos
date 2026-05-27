"use client";

import { useEffect, useState } from "react";

import { Field, Textarea } from "@playaos/ui-kit";
import { Sparkles } from "lucide-react";

import type { ApplicationWizardForm } from "../application-wizard";

interface Step5AboutProps {
  form: ApplicationWizardForm;
  errors: Record<string, string>;
}

// Parse existing about_yourself into two parts if it contains our markers
function parseExistingResponse(text: string): { whyBurningMan: string; whatYoullBring: string } {
  if (text.includes("**Why Burning Man:**") && text.includes("**What I'll bring:**")) {
    const parts = text.split("**What I'll bring:**");
    const whyPart = parts[0].replace("**Why Burning Man:**", "").trim();
    const bringPart = parts[1]?.trim() || "";
    return { whyBurningMan: whyPart, whatYoullBring: bringPart };
  }
  // Legacy single-field response - put it all in the first field
  return { whyBurningMan: text, whatYoullBring: "" };
}

export function Step5About({ form, errors }: Step5AboutProps) {
  const existingValue = form.getFieldValue("about_yourself") || "";

  const parsed = parseExistingResponse(existingValue);
  const [whyBurningMan, setWhyBurningMan] = useState(parsed.whyBurningMan);
  const [whatYoullBring, setWhatYoullBring] = useState(parsed.whatYoullBring);

  // Combine both fields into the single about_yourself field
  useEffect(() => {
    const combined =
      whyBurningMan || whatYoullBring
        ? `**Why Burning Man:** ${whyBurningMan}\n\n**What I'll bring:** ${whatYoullBring}`
        : "";
    form.setFieldValue("about_yourself", combined);
  }, [whyBurningMan, whatYoullBring, form]);

  return (
    <div className="space-y-6">
      {/* Step header */}
      <div className="text-center">
        <Sparkles className="mx-auto h-10 w-10 text-primary" />
        <h2 className="mt-2 font-bold text-xl">Tell us about yourself</h2>
        <p className="text-base-content/60 text-sm">Our team reads every application. This helps us get to know you.</p>
      </div>

      {/* Why Burning Man */}
      <Field htmlFor="about_why_burning_man" label="Why Burning Man?">
        <p className="mb-2 text-base-content/60 text-sm">
          What draws you to the playa? First-timer excitement or veteran perspective welcome.
        </p>
        <Textarea
          id="about_why_burning_man"
          className={errors.about_yourself ? "textarea-error" : ""}
          rows={3}
          placeholder="e.g., I've always wanted to experience the art and community..."
          value={whyBurningMan}
          onChange={(e) => setWhyBurningMan(e.target.value)}
        />
      </Field>

      {/* What you'll bring */}
      <Field htmlFor="about_what_youll_bring" label="What will you bring to the camp?">
        <p className="mb-2 text-base-content/60 text-sm">Skills, energy, ideas—whatever makes you you.</p>
        <Textarea
          id="about_what_youll_bring"
          className={errors.about_yourself ? "textarea-error" : ""}
          rows={3}
          placeholder="e.g., I'm a great cook, love meeting new people, and can DJ..."
          value={whatYoullBring}
          onChange={(e) => setWhatYoullBring(e.target.value)}
        />
      </Field>

      {errors.about_yourself && (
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
          <span>Please fill out both fields (a few sentences each)</span>
        </div>
      )}

      {/* Principles checkbox */}
      <fieldset className="fieldset">
        <form.Field name="agrees_to_principles">
          {({ state, handleChange }) => (
            <label className="label cursor-pointer justify-start gap-3">
              <input
                type="checkbox"
                className="checkbox checkbox-primary"
                checked={state.value}
                onChange={(e) => handleChange(e.target.checked)}
              />
              <span className="label-text">
                I have read the{" "}
                <a
                  href="https://burningman.org/about/10-principles/"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="link link-primary"
                >
                  10 Principles of Burning Man
                </a>{" "}
                and I agree to participate.
              </span>
            </label>
          )}
        </form.Field>
        {errors.agrees_to_principles && <p className="label text-error text-sm">{errors.agrees_to_principles}</p>}
      </fieldset>
    </div>
  );
}
