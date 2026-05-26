"use client";

import { XMarkIcon } from "@heroicons/react/20/solid";
import { Button } from "@playaos/ui-kit";
import { ClipboardList } from "lucide-react";

import type { ApplicationWizardForm } from "../application-wizard";

interface Step1ContactProps {
  form: ApplicationWizardForm;
  referrer: { id: string; displayName: string } | null;
  onClearReferrer: () => void;
  errors: Record<string, string>;
}

export function Step1Contact({ form, referrer, onClearReferrer, errors }: Step1ContactProps) {
  return (
    <div className="space-y-6">
      {/* Step header */}
      <div className="text-center">
        <ClipboardList className="mx-auto h-10 w-10 text-primary" />
        <h2 className="mt-2 font-bold text-xl">Let's start with your info</h2>
        <p className="text-base-content/60 text-sm">We just need a few basics to get started</p>
      </div>

      {/* Name fields - side by side on desktop */}
      <div className="grid gap-4 sm:grid-cols-2">
        <fieldset className="fieldset">
          <label htmlFor="first_name" className="fieldset-legend text-base-content">
            First Name
          </label>
          <form.Field name="first_name">
            {({ state, handleChange, handleBlur }) => (
              <input
                id="first_name"
                type="text"
                className={`input input-bordered w-full border-base-300 ${errors.first_name ? "input-error" : ""}`}
                value={state.value}
                onChange={(e) => handleChange(e.target.value)}
                onBlur={handleBlur}
              />
            )}
          </form.Field>
          {errors.first_name && <p className="label text-error text-sm">{errors.first_name}</p>}
        </fieldset>

        <fieldset className="fieldset">
          <label htmlFor="last_name" className="fieldset-legend text-base-content">
            Last Name
          </label>
          <form.Field name="last_name">
            {({ state, handleChange, handleBlur }) => (
              <input
                id="last_name"
                type="text"
                className={`input input-bordered w-full border-base-300 ${errors.last_name ? "input-error" : ""}`}
                value={state.value}
                onChange={(e) => handleChange(e.target.value)}
                onBlur={handleBlur}
              />
            )}
          </form.Field>
          {errors.last_name && <p className="label text-error text-sm">{errors.last_name}</p>}
        </fieldset>
      </div>

      {/* Email field */}
      <fieldset className="fieldset">
        <label htmlFor="email" className="fieldset-legend text-base-content">
          Email
        </label>
        <form.Field name="email">
          {({ state }) => (
            <input
              id="email"
              type="email"
              className="input input-bordered w-full border-base-300"
              disabled
              value={state.value}
              readOnly
            />
          )}
        </form.Field>
        <p className="label text-base-content/60">This is the email you used to sign in</p>
      </fieldset>

      {/* Phone field */}
      <fieldset className="fieldset">
        <label htmlFor="phone" className="fieldset-legend text-base-content">
          Phone
        </label>
        <form.Field name="phone">
          {({ state, handleChange, handleBlur }) => (
            <input
              id="phone"
              type="tel"
              className={`input input-bordered w-full border-base-300 ${errors.phone ? "input-error" : ""}`}
              placeholder="(555) 123-4567"
              value={state.value}
              onChange={(e) => handleChange(e.target.value)}
              onBlur={handleBlur}
            />
          )}
        </form.Field>
        {errors.phone && <p className="label text-error text-sm">{errors.phone}</p>}
      </fieldset>

      {/* Birthday and Hometown - side by side */}
      <div className="grid gap-4 sm:grid-cols-2">
        <fieldset className="fieldset">
          <label htmlFor="birthday" className="fieldset-legend text-base-content">
            Birthday
          </label>
          <form.Field name="birthday">
            {({ state, handleChange, handleBlur }) => (
              <input
                id="birthday"
                type="date"
                className={`input input-bordered w-full border-base-300 ${errors.birthday ? "input-error" : ""}`}
                value={state.value}
                onChange={(e) => handleChange(e.target.value)}
                onBlur={handleBlur}
              />
            )}
          </form.Field>
          {errors.birthday ? (
            <p className="label text-error text-sm">{errors.birthday}</p>
          ) : (
            <p className="label text-base-content/60 text-xs">So we can give you a birthday shout-out!</p>
          )}
        </fieldset>

        <fieldset className="fieldset">
          <label htmlFor="hometown" className="fieldset-legend text-base-content">
            Where are you from?
          </label>
          <form.Field name="hometown">
            {({ state, handleChange, handleBlur }) => (
              <input
                id="hometown"
                type="text"
                className={`input input-bordered w-full border-base-300 ${errors.hometown ? "input-error" : ""}`}
                placeholder="e.g., Los Angeles, CA"
                value={state.value}
                onChange={(e) => handleChange(e.target.value)}
                onBlur={handleBlur}
              />
            )}
          </form.Field>
          {errors.hometown && <p className="label text-error text-sm">{errors.hometown}</p>}
        </fieldset>
      </div>

      {/* Social Media (optional) */}
      <fieldset className="fieldset">
        <label htmlFor="socials" className="fieldset-legend text-base-content">
          Social Media <span className="font-normal text-base-content/60">(optional)</span>
        </label>
        <form.Field name="socials">
          {({ state, handleChange, handleBlur }) => (
            <textarea
              id="socials"
              rows={2}
              className="textarea textarea-bordered w-full border-base-300"
              placeholder="Instagram, Twitter/X, TikTok, etc."
              value={state.value}
              onChange={(e) => handleChange(e.target.value)}
              onBlur={handleBlur}
            />
          )}
        </form.Field>
      </fieldset>

      {/* Referrer badge */}
      {referrer && (
        <div className="flex items-center gap-2">
          <span className="badge badge-neutral">Referred by {referrer.displayName}</span>
          <Button variant="ghost" size="xs" className="btn-circle" onClick={onClearReferrer}>
            <XMarkIcon className="size-4" />
          </Button>
        </div>
      )}
    </div>
  );
}
