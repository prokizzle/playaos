"use client";

import type { JSX, ReactNode } from "react";

import type { Commitment } from "@playaos/api-client";

import { RadioGroup, TextAreaField, TextField } from "./fields.js";
import { type FormState, SHELTER_TYPES, TICKET_OPTIONS } from "./form-state.js";

export interface ApplicationFormStepsProps {
  step: number;
  values: FormState;
  // Partial: the component reads missing keys as "no error", which a plain
  // Record<string, string> claims cannot happen.
  errors: Partial<Record<string, string>>;
  set: <K extends keyof FormState>(key: K, value: FormState[K]) => void;
  setCommitment: (id: string, value: number | boolean) => void;
  acknowledgmentContent?: ReactNode;
  commitmentDefs: Commitment[];
  commitmentsLoading: boolean;
}

export function ApplicationFormSteps({
  step,
  values,
  errors,
  set,
  setCommitment,
  acknowledgmentContent,
  commitmentDefs,
  commitmentsLoading,
}: ApplicationFormStepsProps): JSX.Element {
  return (
    <>
      {step === 0 && (
        <section>
          <h2 className="playaos-af__title">Before you apply</h2>
          <p className="playaos-af__subtitle">Please review and acknowledge the camp's expectations.</p>
          {acknowledgmentContent ?? (
            <div className="playaos-af__alert">
              This is a participatory camp — members are expected to contribute shifts, pay sliding-scale dues, and help
              build and strike camp. Self-reliance is expected.
            </div>
          )}
          <fieldset className="playaos-af__field" style={{ marginTop: 18 }}>
            <label className="playaos-af__checkbox">
              <input
                type="checkbox"
                checked={values.acknowledged_expectations}
                onChange={(e) => set("acknowledged_expectations", e.target.checked)}
              />
              <span>I have read and understand the participation expectations.</span>
            </label>
            {errors.acknowledged_expectations && (
              <p className="playaos-af__error">{errors.acknowledged_expectations}</p>
            )}
          </fieldset>
        </section>
      )}

      {step === 1 && (
        <section>
          <h2 className="playaos-af__title">Let's start with your info</h2>
          <p className="playaos-af__subtitle">We just need a few basics to get started.</p>
          <div className="playaos-af__grid playaos-af__grid--2">
            <TextField
              id="first_name"
              label="First Name"
              value={values.first_name}
              onChange={(v) => set("first_name", v)}
              error={errors.first_name}
            />
            <TextField
              id="last_name"
              label="Last Name"
              value={values.last_name}
              onChange={(v) => set("last_name", v)}
              error={errors.last_name}
            />
          </div>
          <TextField
            id="email"
            label="Email"
            type="email"
            value={values.email}
            onChange={(v) => set("email", v)}
            error={errors.email}
          />
          <TextField
            id="phone"
            label="Phone"
            type="tel"
            placeholder="(555) 123-4567"
            value={values.phone}
            onChange={(v) => set("phone", v)}
            error={errors.phone}
          />
          <div className="playaos-af__grid playaos-af__grid--2">
            <TextField
              id="birthday"
              label="Birthday"
              type="date"
              value={values.birthday}
              onChange={(v) => set("birthday", v)}
              error={errors.birthday}
            />
            <TextField
              id="hometown"
              label="Where are you from?"
              placeholder="e.g., Los Angeles, CA"
              value={values.hometown}
              onChange={(v) => set("hometown", v)}
              error={errors.hometown}
            />
          </div>
          <TextAreaField
            id="socials"
            label={
              <>
                Social Media <span className="playaos-af__optional">(optional)</span>
              </>
            }
            rows={2}
            placeholder="Instagram, Twitter/X, TikTok, etc."
            value={values.socials}
            onChange={(v) => set("socials", v)}
          />
        </section>
      )}

      {step === 2 && (
        <section>
          <h2 className="playaos-af__title">Your connection to us</h2>
          <p className="playaos-af__subtitle">Tell us how you found the camp.</p>
          <TextAreaField
            id="how_heard"
            label="How did you hear about us?"
            placeholder="Tell us how you found out about the camp..."
            value={values.how_heard}
            onChange={(v) => set("how_heard", v)}
            error={errors.how_heard}
          />
          <RadioGroup
            name="burning_man_before"
            label="Have you been to Burning Man before?"
            inline
            options={[
              { value: "yes", label: "Yes" },
              { value: "no", label: "No" },
            ]}
            value={values.burning_man_before}
            onChange={(v) => set("burning_man_before", v)}
            error={errors.burning_man_before}
          />
          {values.burning_man_before === "yes" && (
            <TextField
              id="burning_man_years"
              label="Which years have you attended?"
              placeholder="e.g., 2019, 2022, 2023"
              value={values.burning_man_years}
              onChange={(v) => set("burning_man_years", v)}
            />
          )}
        </section>
      )}

      {step === 3 && (
        <section>
          <h2 className="playaos-af__title">Camp logistics</h2>
          <p className="playaos-af__subtitle">How you'll be camping with us.</p>
          <RadioGroup
            name="shelter_type"
            label="Shelter Type"
            options={SHELTER_TYPES}
            value={values.shelter_type ?? ""}
            onChange={(v) => set("shelter_type", v as FormState["shelter_type"])}
            error={errors.shelter_type}
          />
          {/* Coalesce like the RadioGroup value above: a null shelter_type passes
              every !== check, which showed this block before anything was picked. */}
          {!["", "car", "truck", "van"].includes(values.shelter_type ?? "") && (
            <TextAreaField
              id="shelter_mates"
              label="Who's sharing your shelter?"
              rows={2}
              placeholder="List the names of people sharing your shelter..."
              value={values.shelter_mates}
              onChange={(v) => set("shelter_mates", v)}
              error={errors.shelter_mates}
            />
          )}
          <RadioGroup
            name="ticket_status"
            label="Ticket Status"
            options={TICKET_OPTIONS}
            value={values.ticket_status ?? ""}
            onChange={(v) => set("ticket_status", v as FormState["ticket_status"])}
            error={errors.ticket_status}
          />
        </section>
      )}

      {step === 4 && (
        <section>
          <h2 className="playaos-af__title">Build &amp; Strike</h2>
          <p className="playaos-af__subtitle">Help us build and break down camp.</p>
          <RadioGroup
            name="build_available"
            label="Can you help with build week?"
            inline
            options={[
              { value: "yes", label: "Yes" },
              { value: "no", label: "No" },
            ]}
            value={values.build_available ? "yes" : "no"}
            onChange={(v) => set("build_available", v === "yes")}
          />
          {values.build_available && (
            <TextAreaField
              id="build_skills"
              label="What skills can you contribute?"
              rows={2}
              placeholder="e.g., I'm good with power tools, cooking, organizing..."
              value={values.build_skills}
              onChange={(v) => set("build_skills", v)}
              error={errors.build_skills}
            />
          )}
          <RadioGroup
            name="strike_available"
            label="Can you help with strike/cleanup?"
            inline
            options={[
              { value: "yes", label: "Yes" },
              { value: "no", label: "No" },
            ]}
            value={values.strike_available ? "yes" : "no"}
            onChange={(v) => set("strike_available", v === "yes")}
          />
          {values.strike_available && (
            <TextAreaField
              id="strike_help"
              label="How can you help with cleanup?"
              rows={2}
              placeholder="e.g., I'm good at packing, cleaning, heavy lifting..."
              value={values.strike_help}
              onChange={(v) => set("strike_help", v)}
              error={errors.strike_help}
            />
          )}

          {commitmentsLoading && <p className="playaos-af__helper">Loading commitments…</p>}

          {commitmentDefs.length > 0 && (
            <>
              <h3 className="playaos-af__subtitle" style={{ marginTop: 18 }}>
                Your commitments
              </h3>
              {commitmentDefs.map((def) => {
                const errorKey = `commitments.${def.id}`;
                if (def.dataType === "boolean") {
                  return (
                    <fieldset className="playaos-af__field" key={def.id}>
                      <label className="playaos-af__checkbox">
                        <input
                          type="checkbox"
                          checked={values.commitments[def.id] === true}
                          onChange={(e) => setCommitment(def.id, e.target.checked)}
                        />
                        <span>{def.displayName}</span>
                      </label>
                      {def.description && <p className="playaos-af__helper">{def.description}</p>}
                      {errors[errorKey] && <p className="playaos-af__error">{errors[errorKey]}</p>}
                    </fieldset>
                  );
                }
                const current = values.commitments[def.id];
                const intValue = typeof current === "number" ? current : (def.minValue ?? 0);
                return (
                  <div className="playaos-af__field" key={def.id}>
                    <label className="playaos-af__label" htmlFor={`commitment-${def.id}`}>
                      {def.displayName}
                    </label>
                    <input
                      id={`commitment-${def.id}`}
                      type="number"
                      className={`playaos-af__input${errors[errorKey] ? " playaos-af__input--error" : ""}`}
                      value={String(intValue)}
                      min={def.minValue ?? undefined}
                      max={def.maxValue ?? undefined}
                      step={1}
                      onChange={(e) => {
                        const raw = e.target.value;
                        if (raw === "") {
                          setCommitment(def.id, def.minValue ?? 0);
                          return;
                        }
                        const parsed = Number(raw);
                        if (!Number.isFinite(parsed)) return;
                        // This branch only renders for dataType "integer" (step={1},
                        // and validateCommitment rejects non-integers). Truncating here
                        // keeps the field from holding a value the validator will refuse
                        // with a "must be a whole number" the user cannot act on — the
                        // spinner already steps by 1, so only typed decimals get here.
                        setCommitment(def.id, Math.trunc(parsed));
                      }}
                    />
                    {def.description && <p className="playaos-af__helper">{def.description}</p>}
                    {errors[errorKey] && <p className="playaos-af__error">{errors[errorKey]}</p>}
                  </div>
                );
              })}
            </>
          )}
        </section>
      )}

      {step === 5 && (
        <section>
          <h2 className="playaos-af__title">Tell us about yourself</h2>
          <p className="playaos-af__subtitle">Our team reads every application. This helps us get to know you.</p>
          <TextAreaField
            id="about_yourself"
            label="Why do you want to join, and what will you bring?"
            rows={5}
            placeholder="A few sentences about what draws you to the playa and what you'll contribute..."
            value={values.about_yourself}
            onChange={(v) => set("about_yourself", v)}
            error={errors.about_yourself}
          />
          <fieldset className="playaos-af__field">
            <label className="playaos-af__checkbox">
              <input
                type="checkbox"
                checked={values.agrees_to_principles}
                onChange={(e) => set("agrees_to_principles", e.target.checked)}
              />
              <span>
                I have read the{" "}
                <a href="https://burningman.org/about/10-principles/" target="_blank" rel="noopener noreferrer">
                  10 Principles of Burning Man
                </a>{" "}
                and I agree to participate.
              </span>
            </label>
            {errors.agrees_to_principles && <p className="playaos-af__error">{errors.agrees_to_principles}</p>}
          </fieldset>
        </section>
      )}
    </>
  );
}
