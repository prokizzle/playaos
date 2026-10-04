"use client";

import { type FormEvent, useState } from "react";

import Image from "next/image";
import { useRouter } from "next/navigation";

import {
  type CustomFieldDefinition,
  type CustomFieldsData,
  isCustomFieldVisible,
} from "@playa-os/portal-data/contracts/custom-fields";
import { Button } from "@playaos/ui-kit";

export interface QuestionnaireGateActions {
  updateQuestionnaire: (answers: Record<string, unknown>) => Promise<{ success: boolean; error?: string }>;
}

interface QuestionnaireGateProps {
  definitions: CustomFieldDefinition[];
  values: CustomFieldsData;
  actions: QuestionnaireGateActions;
  logoSrc?: string;
}

export function QuestionnaireGate({ definitions, values, actions, logoSrc }: QuestionnaireGateProps) {
  const router = useRouter();
  const [answers, setAnswers] = useState<CustomFieldsData>(values);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function setAnswer(key: string, value: string | string[] | boolean | null) {
    setAnswers((current) => ({ ...current, [key]: value }));
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    setIsSubmitting(true);
    const result = await actions.updateQuestionnaire(answers);
    if (result.success) router.refresh();
    else {
      setError(result.error ?? "Failed to save. Please try again.");
      setIsSubmitting(false);
    }
  }

  const visibleDefinitions = definitions.filter((definition) => isCustomFieldVisible(definition, answers));
  const completed = visibleDefinitions.filter((definition) => {
    const value = answers[definition.key];
    return value != null && value !== "" && (!Array.isArray(value) || value.length > 0);
  }).length;

  return (
    <div className="flex min-h-[60vh] items-center justify-center p-8">
      <div className="w-full max-w-2xl space-y-6">
        <div className="text-center">
          <div className="mb-4 flex justify-center">
            <Image
              src={logoSrc ?? "/logo-nav.png"}
              alt=""
              width={1024}
              height={1095}
              className="h-40 w-40 object-contain sm:h-52 sm:w-52"
            />
          </div>
          <h1 className="font-bold text-2xl">Complete Camp Onboarding</h1>
          <p className="mt-2 text-base-content/60">
            Please complete the camp questionnaire before entering the portal.
          </p>
          <p className="mt-1 text-base-content/40 text-sm">
            {completed} of {visibleDefinitions.length} questions answered
          </p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          {visibleDefinitions.map((definition) => {
            const value = answers[definition.key];
            const inputId = `questionnaire_${definition.key}`;
            return (
              <fieldset key={definition.key} className="fieldset">
                {definition.type === "multiselect" ? (
                  <legend className="fieldset-legend">
                    {definition.label}
                    {definition.required ? " *" : ""}
                  </legend>
                ) : (
                  <label className="fieldset-legend" htmlFor={inputId}>
                    {definition.label}
                    {definition.required ? " *" : ""}
                  </label>
                )}
                {definition.help && <p className="mb-1 text-base-content/60 text-sm">{definition.help}</p>}
                {definition.type === "boolean" ? (
                  <select
                    id={inputId}
                    required={definition.required}
                    className="select select-bordered w-full"
                    value={value === true ? "yes" : value === false ? "no" : ""}
                    onChange={(event) => {
                      const selected = event.target.value;
                      setAnswer(definition.key, selected === "" ? null : selected === "yes");
                    }}
                  >
                    <option value="">Select yes or no</option>
                    <option value="yes">Yes</option>
                    <option value="no">No</option>
                  </select>
                ) : definition.type === "select" ? (
                  <select
                    id={inputId}
                    required={definition.required}
                    className="select select-bordered w-full"
                    value={typeof value === "string" ? value : ""}
                    onChange={(event) => setAnswer(definition.key, event.target.value)}
                  >
                    <option value="">Select an option</option>
                    {definition.options?.map((option) => (
                      <option key={option.value} value={option.value}>
                        {option.label}
                      </option>
                    ))}
                  </select>
                ) : definition.type === "multiselect" ? (
                  <div className="grid gap-2 sm:grid-cols-2">
                    {definition.options?.map((option) => {
                      const selected = Array.isArray(value) && value.includes(option.value);
                      return (
                        <label key={option.value} className="flex items-center gap-2">
                          <input
                            type="checkbox"
                            className="checkbox checkbox-sm"
                            checked={selected}
                            onChange={() => {
                              const current = Array.isArray(value) ? value : [];
                              setAnswer(
                                definition.key,
                                selected ? current.filter((item) => item !== option.value) : [...current, option.value],
                              );
                            }}
                          />
                          <span>{option.label}</span>
                        </label>
                      );
                    })}
                  </div>
                ) : definition.type === "textarea" ? (
                  <textarea
                    id={inputId}
                    required={definition.required}
                    className="textarea textarea-bordered min-h-24 w-full"
                    value={typeof value === "string" ? value : ""}
                    placeholder={definition.placeholder}
                    onChange={(event) => setAnswer(definition.key, event.target.value)}
                  />
                ) : (
                  <input
                    id={inputId}
                    type={definition.type === "date" ? "date" : definition.type === "url" ? "url" : "text"}
                    required={definition.required}
                    className="input input-bordered w-full"
                    value={typeof value === "string" ? value : ""}
                    placeholder={definition.placeholder}
                    onChange={(event) => setAnswer(definition.key, event.target.value)}
                  />
                )}
              </fieldset>
            );
          })}

          {error && (
            <div role="alert" className="alert alert-error text-sm">
              {error}
            </div>
          )}
          <Button type="submit" variant="primary" className="w-full" loading={isSubmitting}>
            Save & Continue
          </Button>
        </form>
      </div>
    </div>
  );
}
