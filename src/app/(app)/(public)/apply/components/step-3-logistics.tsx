"use client";

import { Field, Textarea } from "@playaos/ui-kit";
import { useStore } from "@tanstack/react-store";
import { Tent } from "lucide-react";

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
  const shelterType = useStore(form.store, (s) => s.values.shelter_type);
  const ticketStatus = useStore(form.store, (s) => s.values.ticket_status);
  const showShelterMates = shelterType && shelterType !== "car" && shelterType !== "truck" && shelterType !== "van";

  return (
    <div className="space-y-6">
      {/* Step header */}
      <div className="text-center">
        <Tent className="mx-auto h-10 w-10 text-primary" />
        <h2 className="mt-2 font-bold text-xl">Camp logistics</h2>
        <p className="text-base-content/60 text-sm">How you'll be camping with us</p>
      </div>

      {/* Shelter type radio group */}
      <Field
        htmlFor="shelter_type"
        label="Shelter Type"
        legendClassName="text-base-content"
        error={errors.shelter_type}
      >
        <form.Field name="shelter_type">
          {({ handleChange }) => (
            <div className="space-y-2">
              {shelterTypes.map((type, index) => (
                <label key={type.value} className="label cursor-pointer justify-start gap-3">
                  <input
                    type="radio"
                    id={index === 0 ? "shelter_type" : undefined}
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
      </Field>

      {/* Shelter mates - conditional */}
      {showShelterMates && (
        <Field
          htmlFor="shelter_mates"
          label="Who's sharing your shelter?"
          legendClassName="text-base-content"
          className="border-primary/20 border-l-4 pl-4"
        >
          <form.Field name="shelter_mates">
            {({ state, handleChange, handleBlur }) => (
              <Textarea
                id="shelter_mates"
                className="border-base-300"
                rows={2}
                placeholder="List the names of people sharing your shelter..."
                value={state.value}
                onChange={(e) => handleChange(e.target.value)}
                onBlur={handleBlur}
              />
            )}
          </form.Field>
        </Field>
      )}

      {/* Ticket status radio group */}
      <Field
        htmlFor="ticket_status"
        label="Ticket Status"
        legendClassName="text-base-content"
        error={errors.ticket_status}
      >
        <form.Field name="ticket_status">
          {({ handleChange }) => (
            <div className="space-y-2">
              {ticketOptions.map((option, index) => (
                <label key={option.value} className="label cursor-pointer justify-start gap-3">
                  <input
                    type="radio"
                    id={index === 0 ? "ticket_status" : undefined}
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
      </Field>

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
