"use client";

import { type KeyboardEvent, useState } from "react";

import { useSelector } from "@tanstack/react-store";
import { X } from "lucide-react";

import type { ApplicationWizardForm } from "../application-wizard";

function parseTags(value: string): string[] {
  return value
    .split(/[\s,]+/)
    .map((t) => t.trim())
    .filter(Boolean);
}

function serializeTags(tags: string[]): string {
  return tags.join(", ");
}

interface YearTagsInputProps {
  value: string;
  onChange: (value: string) => void;
  onBlur: () => void;
}

function YearTagsInput({ value, onChange, onBlur }: YearTagsInputProps) {
  const [inputVal, setInputVal] = useState("");
  const tags = parseTags(value);
  const currentYear = new Date().getFullYear();

  function addTag(raw: string) {
    const year = raw.trim();
    if (!year) return;
    const num = Number(year);
    const isValidYear = /^\d{4}$/.test(year) && num >= 1986 && num <= currentYear;
    if (!isValidYear || tags.includes(year)) return;
    onChange(serializeTags([...tags, year]));
  }

  function removeTag(tag: string) {
    onChange(serializeTags(tags.filter((t) => t !== tag)));
  }

  function handleKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === " " || e.key === "," || e.key === "Enter") {
      e.preventDefault();
      addTag(inputVal);
      setInputVal("");
    } else if (e.key === "Backspace" && inputVal === "" && tags.length > 0) {
      removeTag(tags[tags.length - 1]);
    }
  }

  function handleBlur() {
    if (inputVal.trim()) {
      addTag(inputVal);
      setInputVal("");
    }
    onBlur();
  }

  return (
    <div className="input input-bordered flex min-h-10 w-full flex-wrap items-center gap-1.5 border-base-300 px-2 py-1.5 focus-within:outline focus-within:outline-2 focus-within:outline-primary focus-within:outline-offset-2">
      {tags.map((tag) => (
        <span key={tag} className="badge badge-primary gap-1">
          {tag}
          <button type="button" aria-label={`Remove ${tag}`} onClick={() => removeTag(tag)} className="cursor-pointer">
            <X className="h-3 w-3" />
          </button>
        </span>
      ))}
      <input
        type="text"
        inputMode="numeric"
        placeholder={tags.length === 0 ? "e.g. 2019 2022 2023" : "add year…"}
        value={inputVal}
        onChange={(e) => setInputVal(e.target.value)}
        onKeyDown={handleKeyDown}
        onBlur={handleBlur}
        className="min-w-[80px] flex-1 bg-transparent text-sm outline-none placeholder:text-base-content/40"
      />
    </div>
  );
}

interface Step2ConnectionProps {
  form: ApplicationWizardForm;
  errors: Record<string, string>;
}

export function Step2Connection({ form, errors }: Step2ConnectionProps) {
  const burningManBefore = useSelector(form.store, (s) => s.values.burning_man_before);

  return (
    <div className="space-y-6">
      {/* Step header */}
      <div className="text-center">
        <span className="text-4xl">🔗</span>
        <h2 className="mt-2 font-bold text-xl">Your connection to us</h2>
        <p className="text-base-content/60 text-sm">Tell us how you found Waffles & House</p>
      </div>

      {/* How heard textarea */}
      <fieldset className="fieldset">
        <label htmlFor="how_heard" className="fieldset-legend text-base-content">
          How did you hear about us?
        </label>
        <form.Field name="how_heard">
          {({ state, handleChange, handleBlur }) => (
            <textarea
              id="how_heard"
              className={`textarea textarea-bordered w-full border-base-300 ${errors.how_heard ? "textarea-error" : ""}`}
              rows={3}
              placeholder="Tell us how you found out about Waffles & House..."
              value={state.value}
              onChange={(e) => handleChange(e.target.value)}
              onBlur={handleBlur}
            />
          )}
        </form.Field>
        {errors.how_heard && <p className="label text-error text-sm">{errors.how_heard}</p>}
      </fieldset>

      {/* Burning Man before radio */}
      <fieldset className="fieldset">
        <legend className="fieldset-legend text-base-content">Have you been to Burning Man before?</legend>
        <form.Field name="burning_man_before">
          {({ state, handleChange }) => (
            <div className="flex gap-4">
              <label className="label cursor-pointer gap-2">
                <input
                  type="radio"
                  name="burning_man_before"
                  className="radio radio-primary"
                  checked={state.value === "yes"}
                  onChange={() => handleChange("yes")}
                />
                <span>Yes</span>
              </label>
              <label className="label cursor-pointer gap-2">
                <input
                  type="radio"
                  name="burning_man_before"
                  className="radio radio-primary"
                  checked={state.value === "no"}
                  onChange={() => handleChange("no")}
                />
                <span>No</span>
              </label>
            </div>
          )}
        </form.Field>
        {errors.burning_man_before && <p className="label text-error text-sm">{errors.burning_man_before}</p>}
      </fieldset>

      {/* Which years - conditional */}
      {burningManBefore === "yes" && (
        <fieldset className="fieldset border-primary/20 border-l-4 pl-4">
          <legend className="fieldset-legend text-base-content">Which years have you attended?</legend>
          <form.Field name="burning_man_years">
            {({ state, handleChange, handleBlur }) => (
              <YearTagsInput value={state.value} onChange={handleChange} onBlur={handleBlur} />
            )}
          </form.Field>
        </fieldset>
      )}

      {/* First-timer alert */}
      {burningManBefore === "no" && (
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
          <span>Welcome! We love first-timers. Our camp will help you prepare for your first burn.</span>
        </div>
      )}
    </div>
  );
}
