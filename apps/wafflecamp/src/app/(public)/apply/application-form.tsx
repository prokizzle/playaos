"use client";

import { useEffect, useState } from "react";

import { useSearchParams } from "next/navigation";

import { XMarkIcon } from "@heroicons/react/20/solid";
import { useForm } from "@tanstack/react-form";
import { useSelector } from "@tanstack/react-store";

import { getReferrerByCode, submitApplication } from "./actions";
import type { ApplicationFormData } from "./schemas";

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
  { value: "unsure", label: "Unsure / Working on it" },
];

export function ApplicationForm() {
  const searchParams = useSearchParams();
  const refCode = searchParams.get("ref");

  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [referrer, setReferrer] = useState<{ id: string; displayName: string } | null>(null);

  const form = useForm({
    defaultValues: {
      first_name: "",
      last_name: "",
      email: "",
      phone: "",
      birthday: "",
      birthday_month: "",
      birthday_day: "",
      birthday_year: "",
      hometown: "",
      referral_code: refCode || "",
      how_heard: "",
      burning_man_before: undefined as "yes" | "no" | undefined,
      burning_man_years: "",
      shelter_type: undefined as
        | "joining_rv"
        | "bringing_rv"
        | "shiftpod_tent"
        | "car"
        | "truck"
        | "van"
        | "unsure"
        | undefined,
      shelter_mates: "",
      ticket_status: undefined as "looking" | "have_ticket" | "unsure" | undefined,
      build_available: false,
      build_skills: "",
      strike_available: false,
      strike_help: "",
      about_yourself: "",
      agrees_to_principles: false,
    },
    onSubmit: async ({ value }) => {
      setIsSubmitting(true);
      setError(null);

      const data = { ...value } as ApplicationFormData;
      if (referrer) {
        data.referral_code = refCode || "";
      }

      const result = await submitApplication(data);

      if (result?.error) {
        setError(result.error);
        setIsSubmitting(false);
      }
    },
  });

  const burningManBefore = useSelector(form.store, (s) => s.values.burning_man_before);
  const shelterType = useSelector(form.store, (s) => s.values.shelter_type);
  const ticketStatus = useSelector(form.store, (s) => s.values.ticket_status);
  const agreesToPrinciples = useSelector(form.store, (s) => s.values.agrees_to_principles);

  // Look up referrer from URL param
  useEffect(() => {
    async function lookupReferrer() {
      if (refCode) {
        const result = await getReferrerByCode(refCode);
        if (result) {
          setReferrer(result);
        }
      }
    }
    lookupReferrer();
  }, [refCode]);

  function clearReferrer() {
    setReferrer(null);
    form.setFieldValue("referral_code", "");
  }

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        e.stopPropagation();
        form.handleSubmit();
      }}
      className="space-y-6"
    >
      {error && (
        <div role="alert" className="alert alert-error">
          <svg
            aria-hidden="true"
            xmlns="http://www.w3.org/2000/svg"
            className="h-6 w-6 shrink-0 stroke-current"
            fill="none"
            viewBox="0 0 24 24"
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth="2"
              d="M10 14l2-2m0 0l2-2m-2 2l-2-2m2 2l2 2m7-2a9 9 0 11-18 0 9 9 0 0118 0z"
            />
          </svg>
          <span>{error}</span>
        </div>
      )}

      {/* Name Section */}
      <div className="card bg-base-100 shadow">
        <div className="card-body">
          <h2 className="card-title">Name</h2>
          <div className="grid gap-4 md:grid-cols-2">
            <fieldset className="fieldset">
              <label htmlFor="first_name" className="fieldset-legend">
                First Name *
              </label>
              <form.Field name="first_name">
                {({ state, handleChange, handleBlur }) => (
                  <input
                    id="first_name"
                    type="text"
                    className="input input-bordered w-full"
                    value={state.value}
                    onChange={(e) => handleChange(e.target.value)}
                    onBlur={handleBlur}
                  />
                )}
              </form.Field>
            </fieldset>
            <fieldset className="fieldset">
              <label htmlFor="last_name" className="fieldset-legend">
                Last Name *
              </label>
              <form.Field name="last_name">
                {({ state, handleChange, handleBlur }) => (
                  <input
                    id="last_name"
                    type="text"
                    className="input input-bordered w-full"
                    value={state.value}
                    onChange={(e) => handleChange(e.target.value)}
                    onBlur={handleBlur}
                  />
                )}
              </form.Field>
            </fieldset>
          </div>
        </div>
      </div>

      {/* Contact Section */}
      <div className="card bg-base-100 shadow">
        <div className="card-body">
          <h2 className="card-title">Contact Information</h2>
          <div className="space-y-4">
            <fieldset className="fieldset">
              <label htmlFor="email" className="fieldset-legend">
                Email *
              </label>
              <form.Field name="email">
                {({ state, handleChange, handleBlur }) => (
                  <input
                    id="email"
                    type="email"
                    className="input input-bordered w-full"
                    value={state.value}
                    onChange={(e) => handleChange(e.target.value)}
                    onBlur={handleBlur}
                  />
                )}
              </form.Field>
            </fieldset>
            <fieldset className="fieldset">
              <label htmlFor="phone" className="fieldset-legend">
                Phone *
              </label>
              <form.Field name="phone">
                {({ state, handleChange, handleBlur }) => (
                  <input
                    id="phone"
                    type="tel"
                    className="input input-bordered w-full"
                    value={state.value}
                    onChange={(e) => handleChange(e.target.value)}
                    onBlur={handleBlur}
                  />
                )}
              </form.Field>
            </fieldset>
          </div>
        </div>
      </div>

      {/* How Did You Hear About Us */}
      <div className="card bg-base-100 shadow">
        <div className="card-body">
          <h2 className="card-title">How did you hear about Waffles & House? *</h2>
          <p className="text-base-content/60 text-sm">Who invited you to join our camp?</p>
          <div className="space-y-4">
            <form.Field name="how_heard">
              {({ state, handleChange, handleBlur }) => (
                <textarea
                  id="how_heard"
                  rows={3}
                  placeholder="Tell us how you found out about Waffles & House..."
                  className="textarea textarea-bordered w-full"
                  value={state.value}
                  onChange={(e) => handleChange(e.target.value)}
                  onBlur={handleBlur}
                />
              )}
            </form.Field>

            {/* Referrer badge (from URL param) */}
            {referrer && (
              <div className="flex items-center gap-2">
                <span className="badge badge-neutral px-3 py-1 text-base">Referred by {referrer.displayName}</span>
                <button type="button" className="btn btn-ghost btn-sm" onClick={clearReferrer}>
                  <XMarkIcon className="h-4 w-4" />
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Burning Man Experience */}
      <div className="card bg-base-100 shadow">
        <div className="card-body">
          <h2 className="card-title">Have you been to Burning Man before? *</h2>
          <form.Field name="burning_man_before">
            {({ handleChange }) => (
              <div className="flex gap-4">
                <label className="label cursor-pointer gap-2">
                  <input
                    type="radio"
                    name="burning_man_before"
                    className="radio radio-primary"
                    checked={burningManBefore === "yes"}
                    onChange={() => handleChange("yes")}
                  />
                  <span>YES</span>
                </label>
                <label className="label cursor-pointer gap-2">
                  <input
                    type="radio"
                    name="burning_man_before"
                    className="radio radio-primary"
                    checked={burningManBefore === "no"}
                    onChange={() => handleChange("no")}
                  />
                  <span>NO</span>
                </label>
              </div>
            )}
          </form.Field>
        </div>
      </div>

      {/* Shelter */}
      <div className="card bg-base-100 shadow">
        <div className="card-body">
          <h2 className="card-title">Shelter *</h2>
          <p className="text-base-content/60 text-sm">How are you planning to camp with us?</p>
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
        </div>
      </div>

      {/* Shelter Mates */}
      <div className="card bg-base-100 shadow">
        <div className="card-body">
          <h2 className="card-title">Shelter Mates</h2>
          <p className="text-base-content/60 text-sm">Who will be joining you in your shelter?</p>
          <form.Field name="shelter_mates">
            {({ state, handleChange, handleBlur }) => (
              <textarea
                id="shelter_mates"
                rows={3}
                placeholder="List the names of people sharing your shelter..."
                className="textarea textarea-bordered w-full"
                value={state.value}
                onChange={(e) => handleChange(e.target.value)}
                onBlur={handleBlur}
              />
            )}
          </form.Field>
        </div>
      </div>

      {/* Tickets */}
      <div className="card bg-base-100 shadow">
        <div className="card-body">
          <h2 className="card-title">Tickets *</h2>
          <p className="text-base-content/60 text-sm">What&apos;s your ticket situation?</p>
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
        </div>
      </div>

      {/* Build Week */}
      <div className="card bg-base-100 shadow">
        <div className="card-body">
          <h2 className="card-title">Build</h2>
          <p className="text-base-content/60 text-sm">What skills can you contribute to build week?</p>
          <form.Field name="build_skills">
            {({ state, handleChange, handleBlur }) => (
              <textarea
                id="build_skills"
                rows={3}
                placeholder="e.g., I'm good with power tools, cooking, organizing..."
                className="textarea textarea-bordered w-full"
                value={state.value}
                onChange={(e) => handleChange(e.target.value)}
                onBlur={handleBlur}
              />
            )}
          </form.Field>
        </div>
      </div>

      {/* Post-Burn */}
      <div className="card bg-base-100 shadow">
        <div className="card-body">
          <h2 className="card-title">Strike</h2>
          <p className="text-base-content/60 text-sm">How can you help with strike/cleanup?</p>
          <form.Field name="strike_help">
            {({ state, handleChange, handleBlur }) => (
              <textarea
                id="strike_help"
                rows={3}
                placeholder="e.g., I'm good at packing, cleaning, heavy lifting..."
                className="textarea textarea-bordered w-full"
                value={state.value}
                onChange={(e) => handleChange(e.target.value)}
                onBlur={handleBlur}
              />
            )}
          </form.Field>
        </div>
      </div>

      {/* About Yourself */}
      <div className="card bg-base-100 shadow">
        <div className="card-body">
          <h2 className="card-title">Tell us about yourself *</h2>
          <div className="space-y-2">
            <form.Field name="about_yourself">
              {({ state, handleChange, handleBlur }) => (
                <textarea
                  id="about_yourself"
                  rows={5}
                  placeholder="What brings you to Burning Man? What are you excited about? What do you hope to contribute to our camp?"
                  className="textarea textarea-bordered w-full"
                  value={state.value}
                  onChange={(e) => handleChange(e.target.value)}
                  onBlur={handleBlur}
                />
              )}
            </form.Field>
            <p className="text-base-content/60 text-sm">Minimum 50 characters</p>
          </div>
        </div>
      </div>

      {/* 10 Principles Agreement */}
      <div className="card bg-base-100 shadow">
        <div className="card-body">
          <h2 className="card-title">10 Principles of Burning Man *</h2>
          <form.Field name="agrees_to_principles">
            {({ handleChange }) => (
              <label className="label cursor-pointer justify-start gap-3">
                <input
                  type="checkbox"
                  id="agrees_to_principles"
                  className="checkbox checkbox-primary"
                  checked={agreesToPrinciples}
                  onChange={(e) => handleChange(e.target.checked)}
                />
                <span className="label-text">
                  I have read the{" "}
                  <a
                    href="https://burningman.org/about/10-principles/"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="link link-primary"
                  >
                    10 Principles of Burning Man
                  </a>{" "}
                  and I agree to participate.
                </span>
              </label>
            )}
          </form.Field>
        </div>
      </div>

      <button type="submit" className="btn btn-primary btn-lg w-full" disabled={isSubmitting}>
        {isSubmitting ? (
          <>
            <span className="loading loading-spinner loading-sm" />
            Submitting...
          </>
        ) : (
          "Submit Application"
        )}
      </button>
    </form>
  );
}
