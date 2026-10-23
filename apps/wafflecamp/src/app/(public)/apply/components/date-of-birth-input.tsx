"use client";

import type { ApplicationWizardForm } from "../application-wizard";

const months = [
  { value: "01", label: "01 - January" },
  { value: "02", label: "02 - February" },
  { value: "03", label: "03 - March" },
  { value: "04", label: "04 - April" },
  { value: "05", label: "05 - May" },
  { value: "06", label: "06 - June" },
  { value: "07", label: "07 - July" },
  { value: "08", label: "08 - August" },
  { value: "09", label: "09 - September" },
  { value: "10", label: "10 - October" },
  { value: "11", label: "11 - November" },
  { value: "12", label: "12 - December" },
];

interface DateOfBirthInputProps {
  form: ApplicationWizardForm;
  label: string;
  helper: string;
  errors: Record<string, string>;
}

function digitsOnly(value: string, maxLength: number): string {
  return value.replace(/\D/g, "").slice(0, maxLength);
}

export function DateOfBirthInput({ form, label, helper, errors }: DateOfBirthInputProps) {
  const error = errors.birthday || errors.birthday_month || errors.birthday_day || errors.birthday_year;
  const messageId = error ? "birthday-error" : "birthday-helper";

  return (
    <fieldset className="fieldset">
      <legend className="fieldset-legend text-base-content">{label}</legend>
      <div className="grid grid-cols-[minmax(0,1fr)_minmax(3rem,4.5rem)_minmax(4.75rem,5.5rem)] gap-3">
        <form.Field name="birthday_month">
          {({ state, handleChange, handleBlur }) => (
            <label htmlFor="birthday_month" className="form-control">
              <span className="label pb-1 text-base-content/70 text-xs">Month</span>
              <select
                id="birthday_month"
                name="birthday_month"
                className={`select select-bordered w-full border-base-300 ${error ? "select-error" : ""}`}
                autoComplete="bday-month"
                aria-describedby={messageId}
                aria-invalid={Boolean(error)}
                value={state.value}
                onChange={(e) => handleChange(e.target.value)}
                onBlur={handleBlur}
              >
                <option value="">Month</option>
                {months.map((month) => (
                  <option key={month.value} value={month.value}>
                    {month.label}
                  </option>
                ))}
              </select>
            </label>
          )}
        </form.Field>

        <form.Field name="birthday_day">
          {({ state, handleChange, handleBlur }) => (
            <label htmlFor="birthday_day" className="form-control">
              <span className="label pb-1 text-base-content/70 text-xs">Day (DD)</span>
              <input
                id="birthday_day"
                name="birthday_day"
                type="text"
                inputMode="numeric"
                pattern="[0-9]*"
                maxLength={2}
                autoComplete="bday-day"
                aria-describedby={messageId}
                aria-invalid={Boolean(error)}
                className={`input input-bordered w-full border-base-300 ${error ? "input-error" : ""}`}
                value={state.value}
                onChange={(e) => handleChange(digitsOnly(e.target.value, 2))}
                onBlur={handleBlur}
              />
            </label>
          )}
        </form.Field>

        <form.Field name="birthday_year">
          {({ state, handleChange, handleBlur }) => (
            <label htmlFor="birthday_year" className="form-control">
              <span className="label pb-1 text-base-content/70 text-xs">Year (YYYY)</span>
              <input
                id="birthday_year"
                name="birthday_year"
                type="text"
                inputMode="numeric"
                pattern="[0-9]*"
                minLength={4}
                maxLength={4}
                autoComplete="bday-year"
                aria-describedby={messageId}
                aria-invalid={Boolean(error)}
                className={`input input-bordered w-full border-base-300 ${error ? "input-error" : ""}`}
                value={state.value}
                onChange={(e) => handleChange(digitsOnly(e.target.value, 4))}
                onBlur={handleBlur}
              />
            </label>
          )}
        </form.Field>
      </div>
      {error ? (
        <p id="birthday-error" role="alert" className="label text-error text-sm">
          {error}
        </p>
      ) : (
        <p id="birthday-helper" className="label text-base-content/60 text-xs">
          {helper}
        </p>
      )}
    </fieldset>
  );
}
