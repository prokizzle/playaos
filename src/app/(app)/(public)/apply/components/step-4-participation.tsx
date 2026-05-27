"use client";

import { Field, Textarea } from "@playaos/ui-kit";
import { useStore } from "@tanstack/react-store";
import { Wrench } from "lucide-react";

import type { ApplicationWizardForm } from "../application-wizard";

interface Step4ParticipationProps {
  form: ApplicationWizardForm;
  errors: Record<string, string>;
}

export function Step4Participation({ form, errors }: Step4ParticipationProps) {
  const buildAvailable = useStore(form.store, (s) => s.values.build_available);
  const strikeAvailable = useStore(form.store, (s) => s.values.strike_available);

  return (
    <div className="space-y-6">
      {/* Step header */}
      <div className="text-center">
        <Wrench className="mx-auto h-10 w-10 text-primary" />
        <h2 className="mt-2 font-bold text-xl">Build & Strike</h2>
        <p className="text-base-content/60 text-sm">Help us build and break down camp</p>
      </div>

      {/* Build section */}
      <Field htmlFor="build_available" label="Can you help with build week?" legendClassName="text-base-content">
        <p className="mb-2 text-base-content/60 text-sm">If yes, we'll ask about your skills</p>
        <form.Field name="build_available">
          {({ state, handleChange }) => (
            <div className="flex gap-4">
              <label className="label cursor-pointer gap-2">
                <input
                  type="radio"
                  id="build_available"
                  name="build_available"
                  className="radio radio-primary"
                  checked={state.value === true}
                  onChange={() => handleChange(true)}
                />
                <span>Yes</span>
              </label>
              <label className="label cursor-pointer gap-2">
                <input
                  type="radio"
                  name="build_available"
                  className="radio radio-primary"
                  checked={state.value === false}
                  onChange={() => handleChange(false)}
                />
                <span>No</span>
              </label>
            </div>
          )}
        </form.Field>
      </Field>

      {/* Build details - conditional */}
      {buildAvailable && (
        <div className="space-y-4 border-primary/20 border-l-4 pl-4">
          <Field
            htmlFor="build_skills"
            label="What skills can you contribute?"
            legendClassName="text-base-content"
            error={errors.build_skills}
          >
            <form.Field name="build_skills">
              {({ state, handleChange, handleBlur }) => (
                <Textarea
                  id="build_skills"
                  className={`border-base-300 ${errors.build_skills ? "textarea-error" : ""}`}
                  rows={2}
                  placeholder="e.g., I'm good with power tools, cooking, organizing..."
                  value={state.value}
                  onChange={(e) => handleChange(e.target.value)}
                  onBlur={handleBlur}
                />
              )}
            </form.Field>
          </Field>
        </div>
      )}

      {/* Strike section */}
      <Field htmlFor="strike_available" label="Can you help with strike/cleanup?" legendClassName="text-base-content">
        <p className="mb-2 text-base-content/60 text-sm">If yes, we'll ask how you can help</p>
        <form.Field name="strike_available">
          {({ state, handleChange }) => (
            <div className="flex gap-4">
              <label className="label cursor-pointer gap-2">
                <input
                  type="radio"
                  id="strike_available"
                  name="strike_available"
                  className="radio radio-primary"
                  checked={state.value === true}
                  onChange={() => handleChange(true)}
                />
                <span>Yes</span>
              </label>
              <label className="label cursor-pointer gap-2">
                <input
                  type="radio"
                  name="strike_available"
                  className="radio radio-primary"
                  checked={state.value === false}
                  onChange={() => handleChange(false)}
                />
                <span>No</span>
              </label>
            </div>
          )}
        </form.Field>
      </Field>

      {/* Strike details - conditional */}
      {strikeAvailable && (
        <div className="space-y-4 border-primary/20 border-l-4 pl-4">
          <Field
            htmlFor="strike_help"
            label="How can you help with cleanup?"
            legendClassName="text-base-content"
            error={errors.strike_help}
          >
            <form.Field name="strike_help">
              {({ state, handleChange, handleBlur }) => (
                <Textarea
                  id="strike_help"
                  className={`border-base-300 ${errors.strike_help ? "textarea-error" : ""}`}
                  rows={2}
                  placeholder="e.g., I'm good at packing, cleaning, heavy lifting..."
                  value={state.value}
                  onChange={(e) => handleChange(e.target.value)}
                  onBlur={handleBlur}
                />
              )}
            </form.Field>
          </Field>
        </div>
      )}
    </div>
  );
}
