"use client";

import { useState, useTransition } from "react";

import { useRouter } from "next/navigation";

import { Button } from "@playaos/ui-kit";

import type { BrandingInput } from "./actions";

interface BrandingFormProps {
  initialValues: BrandingInput;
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
  const [authLogoUrl, setAuthLogoUrl] = useState(initialValues.authLogoUrl ?? "");
  const [authPrimaryColor, setAuthPrimaryColor] = useState(initialValues.authPrimaryColor ?? "");
  const [authLegalCopy, setAuthLegalCopy] = useState(initialValues.authLegalCopy ?? "");
  const [authShowPoweredBy, setAuthShowPoweredBy] = useState(initialValues.authShowPoweredBy);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccess(false);
    startTransition(async () => {
      try {
        const result = await actions.updateBranding({
          logoUrl: logoUrl.trim() || null,
          heroUrl: heroUrl.trim() || null,
          authLogoUrl: authLogoUrl.trim() || null,
          authPrimaryColor: authPrimaryColor.trim() || null,
          authLegalCopy: authLegalCopy.trim() || null,
          authShowPoweredBy,
        });
        if (result.success) {
          setSuccess(true);
          router.refresh();
        } else {
          setError(result.error ?? "Failed to update branding");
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
          <span>Branding updated</span>
        </div>
      )}

      <fieldset className="fieldset">
        <legend className="fieldset-legend">Logo URL</legend>
        <input
          type="url"
          aria-label="Logo URL"
          className="input input-bordered w-full bg-base-200"
          value={logoUrl}
          onChange={(e) => setLogoUrl(e.target.value)}
          placeholder="https://example.com/logo.png"
          disabled={isPending}
        />
      </fieldset>

      <fieldset className="fieldset">
        <legend className="fieldset-legend">Hero Image URL</legend>
        <input
          type="url"
          aria-label="Hero Image URL"
          className="input input-bordered w-full bg-base-200"
          value={heroUrl}
          onChange={(e) => setHeroUrl(e.target.value)}
          placeholder="https://example.com/hero.jpg"
          disabled={isPending}
        />
      </fieldset>

      <div className="divider text-xs">Auth page branding</div>

      <fieldset className="fieldset">
        <legend className="fieldset-legend">Auth Logo URL</legend>
        <input
          type="url"
          aria-label="Auth Logo URL"
          className="input input-bordered w-full bg-base-200"
          value={authLogoUrl}
          onChange={(e) => setAuthLogoUrl(e.target.value)}
          placeholder="https://example.com/auth-logo.png"
          disabled={isPending}
        />
      </fieldset>

      <fieldset className="fieldset">
        <legend className="fieldset-legend">Auth Primary Color (hex)</legend>
        <input
          type="text"
          aria-label="Auth Primary Color"
          className="input input-bordered w-full bg-base-200"
          value={authPrimaryColor}
          onChange={(e) => setAuthPrimaryColor(e.target.value)}
          placeholder="#ff0000"
          disabled={isPending}
        />
      </fieldset>

      <fieldset className="fieldset">
        <legend className="fieldset-legend">Auth Legal Copy</legend>
        <textarea
          aria-label="Auth Legal Copy"
          className="textarea textarea-bordered w-full bg-base-200"
          value={authLegalCopy}
          onChange={(e) => setAuthLegalCopy(e.target.value)}
          maxLength={2000}
          rows={3}
          disabled={isPending}
        />
      </fieldset>

      <label className="label cursor-pointer justify-start gap-3">
        <input
          type="checkbox"
          className="toggle toggle-primary"
          checked={authShowPoweredBy}
          onChange={(e) => setAuthShowPoweredBy(e.target.checked)}
          disabled={isPending}
          aria-label="Show Powered by PlayaOS"
        />
        <span className="label-text">Show &ldquo;Powered by PlayaOS&rdquo;</span>
      </label>

      <div className="flex justify-end">
        <Button variant="primary" type="submit" loading={isPending}>
          {isPending ? "Saving..." : "Save Changes"}
        </Button>
      </div>
    </form>
  );
}
