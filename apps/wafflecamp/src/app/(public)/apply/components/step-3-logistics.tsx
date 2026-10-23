"use client";

import { useSelector } from "@tanstack/react-store";

import type { ApplicationWizardForm } from "../application-wizard";

const shelterTypes = [
  { value: "joining_rv", label: "I'm joining an existing RV/Trailer" },
  { value: "bringing_rv", label: "I'm bringing an RV/Trailer" },
  { value: "shiftpod_tent", label: "Shiftpod / Tent" },
  { value: "car", label: "Car" },
  { value: "truck", label: "Truck" },
  { value: "van", label: "Van" },
  { value: "unsure", label: "Unsure / Don't know yet" },
];

const ticketOptions = [
  { value: "looking", label: "I'm looking for a ticket" },
  { value: "have_ticket", label: "I have a ticket and I'm ready!" },
];

interface Step3LogisticsProps {
  form: ApplicationWizardForm;
  errors: Record<string, string>;
}

export function Step3Logistics({ form, errors }: Step3LogisticsProps) {
  const shelterType = useSelector(form.store, (s) => s.values.shelter_type);
  const ticketStatus = useSelector(form.store, (s) => s.values.ticket_status);
  const showShelterMates = shelterType && shelterType !== "car" && shelterType !== "truck" && shelterType !== "van";

  return (
    <div className="space-y-6">
      {/* Step header */}
      <div className="text-center">
        <span className="text-4xl">🏕️</span>
        <h2 className="mt-2 font-bold text-xl">Camp logistics</h2>
        <p className="text-base-content/60 text-sm">How you'll be camping with us</p>
      </div>

      {/* Shelter type select */}
      <fieldset className="fieldset">
        <legend className="fieldset-legend text-base-content">Shelter Type</legend>
        <form.Field name="shelter_type">
          {({ handleChange }) => (
            <select
              className={`select select-bordered w-full ${errors.shelter_type ? "select-error" : ""}`}
              value={shelterType ?? ""}
              onChange={(e) => handleChange((e.target.value || undefined) as typeof shelterType)}
            >
              <option value="" disabled>
                Select your shelter type...
              </option>
              {shelterTypes.map((type) => (
                <option key={type.value} value={type.value}>
                  {type.label}
                </option>
              ))}
            </select>
          )}
        </form.Field>
        {errors.shelter_type && <p className="text-error text-sm">{errors.shelter_type}</p>}
      </fieldset>

      {/* Shelter mates - conditional */}
      {showShelterMates && (
        <fieldset className="fieldset border-primary/20 border-l-4 pl-4">
          <legend className="fieldset-legend text-base-content">Who's sharing your shelter?</legend>
          <form.Field name="shelter_mates">
            {({ state, handleChange, handleBlur }) => (
              <textarea
                className="textarea textarea-bordered w-full border-base-300"
                rows={2}
                placeholder="List the names of people sharing your shelter..."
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
        <legend className="fieldset-legend text-base-content">Ticket Status</legend>
        <form.Field name="ticket_status">
          {({ handleChange }) => (
            <div className="flex flex-col gap-2">
              {ticketOptions.map((option) => (
                <label key={option.value} className="flex cursor-pointer items-center gap-3">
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
          <span>
            We sometimes have access to tickets for committed members. Being accepted to camp doesn't guarantee a
            ticket, but we'll do our best to help.
          </span>
        </div>
      )}
    </div>
  );
}
