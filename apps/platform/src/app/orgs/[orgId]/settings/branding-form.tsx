"use client";

import { useState, useTransition } from "react";

import { useRouter } from "next/navigation";

import { Button } from "@playaos/ui-kit";

import type { ActionResult, BrandingImageKind, BrandingInput, UploadResult } from "./actions";
import { BrandingImageField } from "./branding-image-field";
import { ColorPicker } from "./color-picker";

interface ImageFieldConfig {
  currentUrl: string | null;
  uploadAction: (formData: FormData) => Promise<UploadResult>;
  removeAction: () => Promise<ActionResult>;
}

interface BrandingFormProps {
  initialValues: BrandingInput;
  imageFields: Record<BrandingImageKind, ImageFieldConfig>;
  actions: {
    updateBranding: (input: BrandingInput) => Promise<ActionResult>;
  };
}

export function BrandingForm({ initialValues, imageFields, actions }: BrandingFormProps) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState(false);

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
    <div className="space-y-6">
      <BrandingImageField
        label="Logo"
        currentUrl={imageFields.logo.currentUrl}
        uploadAction={imageFields.logo.uploadAction}
        removeAction={imageFields.logo.removeAction}
      />
      <BrandingImageField
        label="Hero Image"
        currentUrl={imageFields.hero.currentUrl}
        uploadAction={imageFields.hero.uploadAction}
        removeAction={imageFields.hero.removeAction}
      />

      <div className="divider text-xs">Auth page branding</div>

      <BrandingImageField
        label="Auth Logo"
        currentUrl={imageFields.authLogo.currentUrl}
        uploadAction={imageFields.authLogo.uploadAction}
        removeAction={imageFields.authLogo.removeAction}
      />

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
          <legend className="fieldset-legend">Auth Primary Color (hex)</legend>
          <ColorPicker value={authPrimaryColor} onChange={setAuthPrimaryColor} id="auth-primary-color" />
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
    </div>
  );
}
