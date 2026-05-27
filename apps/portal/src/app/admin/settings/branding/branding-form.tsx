"use client";

import { useState, useTransition } from "react";

import { useRouter } from "next/navigation";

import { Button } from "@playaos/ui-kit";

import type { BrandingInput } from "./actions";

interface BrandingFormProps {
  initialValues: {
    logoUrl: string | null;
    heroUrl: string | null;
    tagline: string | null;
    description: string | null;
  };
  actions: {
    updateBranding: (input: BrandingInput) => Promise<{ success: boolean; error?: string }>;
  };
}

export function BrandingForm({ initialValues, actions }: BrandingFormProps) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState(false);

  const [logoUrl, setLogoUrl] = useState(initialValues.logoUrl ?? "");
  const [heroUrl, setHeroUrl] = useState(initialValues.heroUrl ?? "");
  const [tagline, setTagline] = useState(initialValues.tagline ?? "");
  const [description, setDescription] = useState(initialValues.description ?? "");

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccess(false);

    startTransition(async () => {
      const result = await actions.updateBranding({
        logoUrl: logoUrl.trim() || null,
        heroUrl: heroUrl.trim() || null,
        tagline: tagline.trim() || null,
        description: description.trim() || null,
      });

      if (result.success) {
        setSuccess(true);
        router.refresh();
      } else {
        setError(result.error ?? "Failed to update branding");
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
          <span>Branding updated successfully</span>
        </div>
      )}

      <fieldset className="fieldset">
        <legend className="fieldset-legend">Tagline</legend>
        <input
          type="text"
          className="input input-bordered w-full bg-base-200"
          value={tagline}
          onChange={(e) => setTagline(e.target.value)}
          maxLength={120}
          placeholder="A short tagline for your camp"
          disabled={isPending}
        />
        <p className="mt-1 text-base-content/60 text-xs">{tagline.length}/120 characters</p>
      </fieldset>

      <fieldset className="fieldset">
        <legend className="fieldset-legend">Description</legend>
        <textarea
          className="textarea textarea-bordered w-full bg-base-200"
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          maxLength={500}
          rows={4}
          placeholder="A brief description of your camp"
          disabled={isPending}
        />
        <p className="mt-1 text-base-content/60 text-xs">{description.length}/500 characters</p>
      </fieldset>

      <fieldset className="fieldset">
        <legend className="fieldset-legend">Logo URL</legend>
        <input
          type="url"
          className="input input-bordered w-full bg-base-200"
          value={logoUrl}
          onChange={(e) => setLogoUrl(e.target.value)}
          placeholder="https://example.com/logo.png"
          disabled={isPending}
        />
        <p className="mt-1 text-base-content/60 text-xs">URL to your camp logo image. Image upload coming soon.</p>
      </fieldset>

      <fieldset className="fieldset">
        <legend className="fieldset-legend">Hero Image URL</legend>
        <input
          type="url"
          className="input input-bordered w-full bg-base-200"
          value={heroUrl}
          onChange={(e) => setHeroUrl(e.target.value)}
          placeholder="https://example.com/hero.jpg"
          disabled={isPending}
        />
        <p className="mt-1 text-base-content/60 text-xs">
          URL to your camp hero image for the landing page. Image upload coming soon.
        </p>
      </fieldset>

      <div className="flex justify-end">
        <Button variant="primary" type="submit" loading={isPending}>
          {isPending ? <span className="loading loading-spinner loading-sm" /> : null}
          {isPending ? "Saving..." : "Save Changes"}
        </Button>
      </div>
    </form>
  );
}
