"use client";

import { XMarkIcon } from "@heroicons/react/20/solid";
import { Button, Field, Input, Textarea } from "@playaos/ui-kit";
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
        <Field htmlFor="first_name" label="First Name" legendClassName="text-base-content" error={errors.first_name}>
          <form.Field name="first_name">
            {({ state, handleChange, handleBlur }) => (
              <Input
                id="first_name"
                type="text"
                className={`border-base-300 ${errors.first_name ? "input-error" : ""}`}
                value={state.value}
                onChange={(e) => handleChange(e.target.value)}
                onBlur={handleBlur}
              />
            )}
          </form.Field>
        </Field>

        <Field htmlFor="last_name" label="Last Name" legendClassName="text-base-content" error={errors.last_name}>
          <form.Field name="last_name">
            {({ state, handleChange, handleBlur }) => (
              <Input
                id="last_name"
                type="text"
                className={`border-base-300 ${errors.last_name ? "input-error" : ""}`}
                value={state.value}
                onChange={(e) => handleChange(e.target.value)}
                onBlur={handleBlur}
              />
            )}
          </form.Field>
        </Field>
      </div>

      {/* Email field */}
      <Field
        htmlFor="email"
        label="Email"
        legendClassName="text-base-content"
        helper="This is the email you used to sign in"
      >
        <form.Field name="email">
          {({ state }) => (
            <Input id="email" type="email" className="border-base-300" disabled value={state.value} readOnly />
          )}
        </form.Field>
      </Field>

      {/* Phone field */}
      <Field htmlFor="phone" label="Phone" legendClassName="text-base-content" error={errors.phone}>
        <form.Field name="phone">
          {({ state, handleChange, handleBlur }) => (
            <Input
              id="phone"
              type="tel"
              className={`border-base-300 ${errors.phone ? "input-error" : ""}`}
              placeholder="(555) 123-4567"
              value={state.value}
              onChange={(e) => handleChange(e.target.value)}
              onBlur={handleBlur}
            />
          )}
        </form.Field>
      </Field>

      {/* Birthday and Hometown - side by side */}
      <div className="grid gap-4 sm:grid-cols-2">
        <Field
          htmlFor="birthday"
          label="Birthday"
          legendClassName="text-base-content"
          error={errors.birthday}
          helper="So we can give you a birthday shout-out!"
        >
          <form.Field name="birthday">
            {({ state, handleChange, handleBlur }) => (
              <Input
                id="birthday"
                type="date"
                className={`border-base-300 ${errors.birthday ? "input-error" : ""}`}
                value={state.value}
                onChange={(e) => handleChange(e.target.value)}
                onBlur={handleBlur}
              />
            )}
          </form.Field>
        </Field>

        <Field
          htmlFor="hometown"
          label="Where are you from?"
          legendClassName="text-base-content"
          error={errors.hometown}
        >
          <form.Field name="hometown">
            {({ state, handleChange, handleBlur }) => (
              <Input
                id="hometown"
                type="text"
                className={`border-base-300 ${errors.hometown ? "input-error" : ""}`}
                placeholder="e.g., Los Angeles, CA"
                value={state.value}
                onChange={(e) => handleChange(e.target.value)}
                onBlur={handleBlur}
              />
            )}
          </form.Field>
        </Field>
      </div>

      {/* Social Media (optional) */}
      <Field
        htmlFor="socials"
        label={
          <>
            Social Media <span className="font-normal text-base-content/60">(optional)</span>
          </>
        }
        legendClassName="text-base-content"
      >
        <form.Field name="socials">
          {({ state, handleChange, handleBlur }) => (
            <Textarea
              id="socials"
              rows={2}
              className="border-base-300"
              placeholder="Instagram, Twitter/X, TikTok, etc."
              value={state.value}
              onChange={(e) => handleChange(e.target.value)}
              onBlur={handleBlur}
            />
          )}
        </form.Field>
      </Field>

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
