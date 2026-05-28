"use client";

import { useState, useTransition } from "react";

import { useRouter } from "next/navigation";

import { Button } from "@playaos/ui-kit";

import type { GeneralInput } from "./actions";

interface GeneralFormProps {
  initialValues: { name: string; slug: string; description: string | null; tagline: string | null };
  actions: {
    updateGeneral: (input: GeneralInput) => Promise<{ success: boolean; error?: string }>;
  };
}

export function GeneralForm({ initialValues, actions }: GeneralFormProps) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState(false);

  const [name, setName] = useState(initialValues.name);
  const [description, setDescription] = useState(initialValues.description ?? "");
  const [tagline, setTagline] = useState(initialValues.tagline ?? "");

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccess(false);
    startTransition(async () => {
      try {
        const result = await actions.updateGeneral({
          name: name.trim(),
          description: description.trim() || null,
          tagline: tagline.trim() || null,
        });
        if (result.success) {
          setSuccess(true);
          router.refresh();
        } else {
          setError(result.error ?? "Failed to update settings");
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
          <span>Settings updated</span>
        </div>
      )}

      <fieldset className="fieldset">
        <legend className="fieldset-legend">Name</legend>
        <input
          type="text"
          aria-label="Name"
          className="input input-bordered w-full bg-base-200"
          value={name}
          onChange={(e) => setName(e.target.value)}
          maxLength={80}
          disabled={isPending}
        />
      </fieldset>

      <fieldset className="fieldset">
        <legend className="fieldset-legend">Subdomain (slug)</legend>
        <p className="font-mono text-base-content/70 text-sm">{initialValues.slug}</p>
        <p className="mt-1 text-base-content/60 text-xs">Renaming the subdomain is not supported here.</p>
      </fieldset>

      <fieldset className="fieldset">
        <legend className="fieldset-legend">Tagline</legend>
        <input
          type="text"
          aria-label="Tagline"
          className="input input-bordered w-full bg-base-200"
          value={tagline}
          onChange={(e) => setTagline(e.target.value)}
          maxLength={120}
          disabled={isPending}
        />
      </fieldset>

      <fieldset className="fieldset">
        <legend className="fieldset-legend">Description</legend>
        <textarea
          aria-label="Description"
          className="textarea textarea-bordered w-full bg-base-200"
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          maxLength={500}
          rows={4}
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
