"use client";

import { type SbBlokData, storyblokEditable } from "@/lib/cms-compat";
import { useStore } from "@tanstack/react-store";

import { APPLY_STEP3_DEFAULTS, type ApplyStep3Blok, blokText } from "@/lib/storyblok/apply-step3";

import type { ApplicationWizardForm } from "../application-wizard";

interface Step3LogisticsBlokProps {
  blok: ApplyStep3Blok;
  form: ApplicationWizardForm;
  errors: Record<string, string>;
}

export function Step3LogisticsBlok({ blok, form, errors }: Step3LogisticsBlokProps) {
  const d = APPLY_STEP3_DEFAULTS.logistics;
  const headerEmoji = blokText(blok, "header_emoji", d.header_emoji);
  const title = blokText(blok, "title", d.title);
  const subtitle = blokText(blok, "subtitle", d.subtitle);
  const shelterTypeLabel = blokText(blok, "shelter_type_label", d.shelter_type_label);
  const shelterMatesLabel = blokText(blok, "shelter_mates_label", d.shelter_mates_label);
  const shelterMatesPlaceholder = blokText(blok, "shelter_mates_placeholder", d.shelter_mates_placeholder);
  const ticketStatusLabel = blokText(blok, "ticket_status_label", d.ticket_status_label);
  const ticketLookingMessage = blokText(blok, "ticket_looking_message", d.ticket_looking_message);

  const shelterTypes = [
    { value: "joining_rv", label: blokText(blok, "shelter_joining_rv", d.shelter_joining_rv) },
    { value: "bringing_rv", label: blokText(blok, "shelter_bringing_rv", d.shelter_bringing_rv) },
    { value: "shiftpod_tent", label: blokText(blok, "shelter_shiftpod_tent", d.shelter_shiftpod_tent) },
    { value: "car", label: blokText(blok, "shelter_car", d.shelter_car) },
    { value: "truck", label: blokText(blok, "shelter_truck", d.shelter_truck) },
    { value: "van", label: blokText(blok, "shelter_van", d.shelter_van) },
    { value: "unsure", label: blokText(blok, "shelter_unsure", d.shelter_unsure) },
  ];

  const ticketOptions = [
    { value: "looking", label: blokText(blok, "ticket_looking", d.ticket_looking) },
    { value: "have_ticket", label: blokText(blok, "ticket_have", d.ticket_have) },
  ];

  const shelterType = useStore(form.store, (s) => s.values.shelter_type);
  const ticketStatus = useStore(form.store, (s) => s.values.ticket_status);
  const showShelterMates = shelterType && shelterType !== "car" && shelterType !== "truck" && shelterType !== "van";

  return (
    <div className="space-y-6" {...storyblokEditable(blok as SbBlokData)}>
      {/* Step header */}
      <div className="text-center">
        <span className="text-4xl">{headerEmoji}</span>
        <h2 className="mt-2 font-bold text-xl">{title}</h2>
        <p className="text-base-content/60 text-sm">{subtitle}</p>
      </div>

      {/* Shelter type radio group */}
      <fieldset className="fieldset">
        <legend className="fieldset-legend text-base-content">{shelterTypeLabel}</legend>
        <form.Field name="shelter_type">
          {({ handleChange }) => (
            <div className="space-y-2">
              {shelterTypes.map((type) => (
                <label key={type.value} className="label cursor-pointer justify-start gap-3">
                  <input
                    type="radio"
                    name="shelter_type"
                    className="radio radio-primary"
                    checked={shelterType === type.value}
                    onChange={() => handleChange(type.value as typeof shelterType)}
                  />
                  <span>{type.label}</span>
                </label>
              ))}
            </div>
          )}
        </form.Field>
        {errors.shelter_type && <p className="label text-error text-sm">{errors.shelter_type}</p>}
      </fieldset>

      {/* Shelter mates - conditional */}
      {showShelterMates && (
        <fieldset className="fieldset border-primary/20 border-l-4 pl-4">
          <legend className="fieldset-legend text-base-content">{shelterMatesLabel}</legend>
          <form.Field name="shelter_mates">
            {({ state, handleChange, handleBlur }) => (
              <textarea
                className="textarea textarea-bordered w-full border-base-300"
                rows={2}
                placeholder={shelterMatesPlaceholder}
                value={state.value}
                onChange={(e) => handleChange(e.target.value)}
                onBlur={handleBlur}
              />
            )}
          </form.Field>
        </fieldset>
      )}

      {/* Ticket status radio group */}
      <fieldset className="fieldset">
        <legend className="fieldset-legend text-base-content">{ticketStatusLabel}</legend>
        <form.Field name="ticket_status">
          {({ handleChange }) => (
            <div className="space-y-2">
              {ticketOptions.map((option) => (
                <label key={option.value} className="label cursor-pointer justify-start gap-3">
                  <input
                    type="radio"
                    name="ticket_status"
                    className="radio radio-primary"
                    checked={ticketStatus === option.value}
                    onChange={() => handleChange(option.value as typeof ticketStatus)}
                  />
                  <span>{option.label}</span>
                </label>
              ))}
            </div>
          )}
        </form.Field>
        {errors.ticket_status && <p className="label text-error text-sm">{errors.ticket_status}</p>}
      </fieldset>

      {/* Looking for ticket alert */}
      {ticketStatus === "looking" && (
        <div role="alert" className="alert alert-info">
          <svg
            aria-hidden="true"
            xmlns="http://www.w3.org/2000/svg"
            fill="none"
            viewBox="0 0 24 24"
            className="h-6 w-6 shrink-0 stroke-current"
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth="2"
              d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z"
            />
          </svg>
          <span>{ticketLookingMessage}</span>
        </div>
      )}
    </div>
  );
}
