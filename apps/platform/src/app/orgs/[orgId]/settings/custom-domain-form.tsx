"use client";

import { useState } from "react";

import { Button } from "@playaos/ui-kit";

import type { CustomDomainInput } from "./actions";
import { FormFeedback } from "./form-feedback";
import { useSettingsForm } from "./use-settings-form";

interface CustomDomainFormProps {
  initialValues: { customDomain: string | null; authCustomDomain: string | null };
  actions: {
    saveCustomDomain: (input: CustomDomainInput) => Promise<{ success: boolean; error?: string }>;
  };
}

export function CustomDomainForm({ initialValues, actions }: CustomDomainFormProps) {
  const { isPending, error, success, submit } = useSettingsForm(
    actions.saveCustomDomain,
    "Failed to save custom domain",
  );

  const [customDomain, setCustomDomain] = useState(initialValues.customDomain ?? "");
  const [authCustomDomain, setAuthCustomDomain] = useState(initialValues.authCustomDomain ?? "");

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    submit({ customDomain: customDomain.trim(), authCustomDomain: authCustomDomain.trim() || null });
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-6">
      <FormFeedback error={error} success={success} successMessage="Custom domain saved" />

      <fieldset className="fieldset">
        <legend className="fieldset-legend">Custom domain</legend>
        <input
          type="text"
          aria-label="Custom domain"
          className="input input-bordered w-full bg-base-200"
          value={customDomain}
          onChange={(e) => setCustomDomain(e.target.value)}
          placeholder="camp.example.com"
          disabled={isPending}
        />
      </fieldset>

      <fieldset className="fieldset">
        <legend className="fieldset-legend">Auth custom domain</legend>
        <input
          type="text"
          aria-label="Auth custom domain"
          className="input input-bordered w-full bg-base-200"
          value={authCustomDomain}
          onChange={(e) => setAuthCustomDomain(e.target.value)}
          placeholder="auth.camp.example.com"
          disabled={isPending}
        />
      </fieldset>

      <div className="flex justify-end">
        <Button variant="primary" type="submit" loading={isPending}>
          {isPending ? "Saving..." : "Save Changes"}
        </Button>
      </div>
    </form>
  );
}
