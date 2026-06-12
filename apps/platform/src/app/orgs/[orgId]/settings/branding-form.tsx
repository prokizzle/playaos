"use client";

import { useState } from "react";

import { Button } from "@playaos/ui-kit";

import type { ActionResult, BrandingImageKind, BrandingInput, UploadResult } from "./actions";
import { BrandingImageField } from "./branding-image-field";
import { ColorPicker } from "./color-picker";
import { FormFeedback } from "./form-feedback";
import { useSettingsForm } from "./use-settings-form";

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
  const { isPending, error, success, submit } = useSettingsForm(actions.updateBranding, "Failed to update branding");

  const [authPrimaryColor, setAuthPrimaryColor] = useState(initialValues.authPrimaryColor ?? "");
  const [authLegalCopy, setAuthLegalCopy] = useState(initialValues.authLegalCopy ?? "");
  const [authShowPoweredBy, setAuthShowPoweredBy] = useState(initialValues.authShowPoweredBy);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    submit({
      authPrimaryColor: authPrimaryColor.trim() || null,
      authLegalCopy: authLegalCopy.trim() || null,
      authShowPoweredBy,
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
        <FormFeedback error={error} success={success} successMessage="Branding updated" />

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
