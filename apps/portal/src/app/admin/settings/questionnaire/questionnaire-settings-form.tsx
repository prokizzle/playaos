"use client";

import { useState, useTransition } from "react";

import type { CustomFieldDefinition, CustomFieldTarget } from "@playa-os/portal-data/contracts/custom-fields";
import { Button } from "@playaos/ui-kit";

import { updateQuestionnaireMappings } from "./actions";

const targetOptions: { value: CustomFieldTarget; label: string }[] = [
  { value: "custom", label: "Custom fields only" },
  { value: "profile.firstName", label: "Profile: first name" },
  { value: "profile.lastName", label: "Profile: last name" },
  { value: "profile.phone", label: "Profile: phone" },
  { value: "profile.emergencyContactName", label: "Profile: emergency contact name" },
  { value: "profile.emergencyContactPhone", label: "Profile: emergency contact phone" },
  { value: "profile.dietaryRestrictions", label: "Profile: dietary restrictions" },
  { value: "profile.tshirtSize", label: "Profile: t-shirt size" },
  { value: "campYear.transportMode", label: "Camp year: transport mode" },
];

export function QuestionnaireSettingsForm({ definitions }: { definitions: CustomFieldDefinition[] }) {
  const [localDefinitions, setLocalDefinitions] = useState(definitions);
  const [isPending, startTransition] = useTransition();
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  function updateTarget(key: string, target: CustomFieldTarget) {
    setLocalDefinitions((current) =>
      current.map((definition) => (definition.key === key ? { ...definition, target } : definition)),
    );
    setMessage(null);
  }

  function save() {
    setError(null);
    setMessage(null);
    startTransition(async () => {
      const result = await updateQuestionnaireMappings(localDefinitions);
      if (result.success) setMessage("Question mappings saved.");
      else setError(result.error ?? "Failed to save questionnaire mappings.");
    });
  }

  if (localDefinitions.length === 0) {
    return <div className="alert">No questionnaire is configured for this camp.</div>;
  }

  return (
    <div className="space-y-4">
      {message && <div className="alert alert-success">{message}</div>}
      {error && <div className="alert alert-error">{error}</div>}
      <div className="overflow-x-auto rounded-box bg-base-100 shadow">
        <table className="table">
          <thead>
            <tr>
              <th>Question</th>
              <th>Type</th>
              <th>Required</th>
              <th>Save answer to</th>
            </tr>
          </thead>
          <tbody>
            {localDefinitions.map((definition) => (
              <tr key={definition.key}>
                <td>
                  <div className="font-medium">{definition.label}</div>
                  <div className="text-base-content/50 text-xs">{definition.key}</div>
                </td>
                <td>{definition.type}</td>
                <td>{definition.required ? "Yes" : "No"}</td>
                <td>
                  <select
                    className="select select-bordered select-sm min-w-64"
                    value={definition.target ?? "custom"}
                    onChange={(event) => updateTarget(definition.key, event.target.value as CustomFieldTarget)}
                    disabled={isPending}
                    aria-label={`Mapping for ${definition.label}`}
                  >
                    {targetOptions.map((option) => (
                      <option key={option.value} value={option.value}>
                        {option.label}
                      </option>
                    ))}
                  </select>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <Button type="button" variant="primary" loading={isPending} onClick={save}>
        Save mappings
      </Button>
    </div>
  );
}
