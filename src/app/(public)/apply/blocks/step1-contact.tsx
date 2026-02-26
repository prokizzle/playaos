"use client";

import { XMarkIcon } from "@heroicons/react/20/solid";
import { type SbBlokData, storyblokEditable } from "@/lib/cms-compat";

import { APPLY_STEP1_DEFAULTS, type ApplyStep1Blok, blokText } from "@/lib/storyblok/apply-step1";

import type { ApplicationWizardForm } from "../application-wizard";

interface Step1ContactBlokProps {
  blok: ApplyStep1Blok;
  form: ApplicationWizardForm;
  referrer: { id: string; displayName: string } | null;
  onClearReferrer: () => void;
  errors: Record<string, string>;
}

export function Step1ContactBlok({ blok, form, referrer, onClearReferrer, errors }: Step1ContactBlokProps) {
  const d = APPLY_STEP1_DEFAULTS.contact;
  const headerEmoji = blokText(blok, "header_emoji", d.header_emoji);
  const title = blokText(blok, "title", d.title);
  const subtitle = blokText(blok, "subtitle", d.subtitle);
  const firstNameLabel = blokText(blok, "first_name_label", d.first_name_label);
  const lastNameLabel = blokText(blok, "last_name_label", d.last_name_label);
  const emailLabel = blokText(blok, "email_label", d.email_label);
  const emailHelper = blokText(blok, "email_helper", d.email_helper);
  const phoneLabel = blokText(blok, "phone_label", d.phone_label);
  const phonePlaceholder = blokText(blok, "phone_placeholder", d.phone_placeholder);
  const birthdayLabel = blokText(blok, "birthday_label", d.birthday_label);
  const birthdayHelper = blokText(blok, "birthday_helper", d.birthday_helper);
  const hometownLabel = blokText(blok, "hometown_label", d.hometown_label);
  const hometownPlaceholder = blokText(blok, "hometown_placeholder", d.hometown_placeholder);
  const socialsLabel = blokText(blok, "socials_label", d.socials_label);
  const socialsPlaceholder = blokText(blok, "socials_placeholder", d.socials_placeholder);

  return (
    <div className="space-y-6" {...storyblokEditable(blok as SbBlokData)}>
      {/* Step header */}
      <div className="text-center">
        <span className="text-4xl">{headerEmoji}</span>
        <h2 className="mt-2 font-bold text-xl">{title}</h2>
        <p className="text-base-content/60 text-sm">{subtitle}</p>
      </div>

      {/* Name fields - side by side on desktop */}
      <div className="grid gap-4 sm:grid-cols-2">
        <fieldset className="fieldset">
          <label htmlFor="first_name" className="fieldset-legend text-base-content">
            {firstNameLabel}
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
            {lastNameLabel}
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
          {emailLabel}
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
        <p className="label text-base-content/60">{emailHelper}</p>
      </fieldset>

      {/* Phone field */}
      <fieldset className="fieldset">
        <label htmlFor="phone" className="fieldset-legend text-base-content">
          {phoneLabel}
        </label>
        <form.Field name="phone">
          {({ state, handleChange, handleBlur }) => (
            <input
              id="phone"
              type="tel"
              className={`input input-bordered w-full border-base-300 ${errors.phone ? "input-error" : ""}`}
              placeholder={phonePlaceholder}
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
            {birthdayLabel}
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
            <p className="label text-base-content/60 text-xs">{birthdayHelper}</p>
          )}
        </fieldset>

        <fieldset className="fieldset">
          <label htmlFor="hometown" className="fieldset-legend text-base-content">
            {hometownLabel}
          </label>
          <form.Field name="hometown">
            {({ state, handleChange, handleBlur }) => (
              <input
                id="hometown"
                type="text"
                className={`input input-bordered w-full border-base-300 ${errors.hometown ? "input-error" : ""}`}
                placeholder={hometownPlaceholder}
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
          {socialsLabel} <span className="font-normal text-base-content/60">(optional)</span>
        </label>
        <form.Field name="socials">
          {({ state, handleChange, handleBlur }) => (
            <textarea
              id="socials"
              rows={2}
              className="textarea textarea-bordered w-full border-base-300"
              placeholder={socialsPlaceholder}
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
          <button type="button" className="btn btn-ghost btn-xs btn-circle" onClick={onClearReferrer}>
            <XMarkIcon className="size-4" />
          </button>
        </div>
      )}
    </div>
  );
}
