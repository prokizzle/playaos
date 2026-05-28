"use client";

import { useState, useTransition } from "react";

import { useRouter } from "next/navigation";

import { Button } from "@playaos/ui-kit";

import type { CustomDomainInput } from "./actions";

interface CustomDomainFormProps {
  initialValues: { customDomain: string | null; authCustomDomain: string | null };
  actions: {
    saveCustomDomain: (input: CustomDomainInput) => Promise<{ success: boolean; error?: string }>;
  };
}

export function CustomDomainForm({ initialValues, actions }: CustomDomainFormProps) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState(false);

  const [customDomain, setCustomDomain] = useState(initialValues.customDomain ?? "");
  const [authCustomDomain, setAuthCustomDomain] = useState(initialValues.authCustomDomain ?? "");

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccess(false);
    startTransition(async () => {
      try {
        const result = await actions.saveCustomDomain({
          customDomain: customDomain.trim(),
          authCustomDomain: authCustomDomain.trim() || null,
        });
        if (result.success) {
          setSuccess(true);
          router.refresh();
        } else {
          setError(result.error ?? "Failed to save custom domain");
        }
      } catch {
        setError("Something went wrong. Please try again.");
      }
    });
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-6">
      {error && (
        <div role="alert" className="alert alert-error text-sm">
          <span>{error}</span>
        </div>
      )}
      {success && (
        <div role="alert" className="alert alert-success text-sm">
          <span>Custom domain saved</span>
        </div>
      )}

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
