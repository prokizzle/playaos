"use client";

import { useState, useTransition } from "react";

import type { Result } from "@/lib/errors/result";

export interface ExternalLinkFormActions {
  updateSchedulingType: (type: "google" | "external" | "manual", url?: string) => Promise<Result<unknown>>;
}

interface ExternalLinkFormProps {
  initialUrl?: string | null;
  isActive: boolean;
  actions: ExternalLinkFormActions;
}

export function ExternalLinkForm({ initialUrl, isActive, actions }: ExternalLinkFormProps) {
  const [url, setUrl] = useState(initialUrl || "");
  const [isPending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState(false);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccess(false);

    startTransition(async () => {
      const result = await actions.updateSchedulingType("external", url);
      if (!result.success) {
        setError(result.error || "Failed to save scheduling link");
      } else {
        setSuccess(true);
        setTimeout(() => setSuccess(false), 3000);
      }
    });
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <div>
        <label htmlFor="external-url" className="mb-2 block font-medium text-sm">
          Scheduling Link
        </label>
        <input
          id="external-url"
          type="url"
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          placeholder="https://calendly.com/your-name"
          className="input input-bordered w-full bg-base-200"
          required
        />
        <p className="mt-1 text-base-content/60 text-xs">Enter your Calendly, Cal.com, or other scheduling tool link</p>
      </div>

      {error && (
        <div className="alert alert-error py-2 text-sm">
          <span>{error}</span>
        </div>
      )}

      {success && (
        <div className="alert alert-success py-2 text-sm">
          <span>Scheduling link saved successfully!</span>
        </div>
      )}

      <button type="submit" disabled={isPending || !url} className="btn btn-primary">
        {isPending ? <span className="loading loading-spinner loading-sm" /> : null}
        {isActive ? "Update Link" : "Save Link"}
      </button>
    </form>
  );
}
