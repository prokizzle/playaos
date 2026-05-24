"use client";

import { getCampFeatures } from "@playa-os/portal-data/config/camp";
import { useStore } from "@tanstack/react-store";
import { AlertTriangle, CheckCircle, CreditCard, PartyPopper, Utensils } from "lucide-react";

import { DUES_INFO, formatCurrency, getShiftExpectations } from "@/lib/content";

import type { ApplicationWizardForm } from "../application-wizard";

interface Step0AcknowledgmentProps {
  form: ApplicationWizardForm;
  errors: Record<string, string>;
}

export function Step0Acknowledgment({ form, errors }: Step0AcknowledgmentProps) {
  const isAcknowledged = useStore(form.store, (s) => s.values.acknowledged_expectations);
  const { offersMeals } = getCampFeatures();
  const shiftExpectations = getShiftExpectations(offersMeals);

  return (
    <div className="space-y-6">
      <div>
        <h2 className="font-semibold text-xl">Before You Apply</h2>
        <p className="text-base-content/60 text-sm">
          Please read and acknowledge the following expectations before starting your application.
        </p>
      </div>

      {/* What we do */}
      <div className="rounded-lg border border-base-300 bg-base-100 p-4">
        <h3 className="mb-3 flex items-center gap-2 font-semibold">
          <PartyPopper className="h-5 w-5 text-primary" />
          What We Do
        </h3>
        <p className="text-base-content/80 text-sm">
          We're a participatory camp — everyone contributes to make the magic happen.
        </p>
      </div>

      {/* Shift expectations */}
      <div className="rounded-lg border border-base-300 bg-base-100 p-4">
        <h3 className="mb-3 flex items-center gap-2 font-semibold">
          <Utensils className="h-5 w-5 text-primary" />
          Your Commitments
        </h3>
        <p className="mb-3 text-base-content/60 text-sm">{shiftExpectations.summary}</p>
        <ul className="space-y-2">
          {shiftExpectations.requirements.map((req) => (
            <li key={req.name} className="flex items-start gap-2 text-sm">
              <CheckCircle className="mt-0.5 h-4 w-4 shrink-0 text-success" />
              <span>
                <span className="font-medium">{req.name}</span>
                <span className="text-base-content/60"> — {req.description}</span>
              </span>
            </li>
          ))}
        </ul>
      </div>

      {/* Dues overview */}
      <div className="rounded-lg border border-base-300 bg-base-100 p-4">
        <h3 className="mb-3 flex items-center gap-2 font-semibold">
          <CreditCard className="h-5 w-5 text-primary" />
          Camp Dues
        </h3>
        <p className="text-base-content/80 text-sm">
          Camp dues are sliding scale from <strong>{formatCurrency(DUES_INFO.minAmount)}</strong> to{" "}
          <strong>{formatCurrency(DUES_INFO.maxAmount)}</strong> per person. This covers power, water
          {offersMeals ? ", meals," : ""} and all camp infrastructure.
        </p>
        <p className="mt-2 text-base-content/60 text-sm">
          Pay what you honestly can — if everyone does, it evens out. Scholarships are available if the base amount is
          out of reach.
        </p>
      </div>

      {/* Self-reliance note */}
      <div className="rounded-lg border border-warning/30 bg-warning/10 p-4">
        <div className="flex gap-3">
          <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-warning" />
          <div>
            <h4 className="font-semibold text-warning-content">Self-Reliance Expected</h4>
            <p className="mt-1 text-sm text-warning-content/80">
              We are looking for self-reliant campers who are excited to participate. If you are a first-time burner,
              please be prepared to discuss your preparation plans during the interview.
            </p>
          </div>
        </div>
      </div>

      {/* Acknowledgment checkbox */}
      <fieldset className="fieldset">
        <form.Field name="acknowledged_expectations">
          {({ state, handleChange, handleBlur }) => (
            <label className="flex cursor-pointer items-start gap-3">
              <input
                type="checkbox"
                checked={state.value}
                onChange={(e) => handleChange(e.target.checked)}
                onBlur={handleBlur}
                className={`checkbox checkbox-primary mt-0.5 ${errors.acknowledged_expectations ? "checkbox-error" : ""}`}
              />
              <span className="text-sm">
                <span className="font-medium">I understand the expectations</span>
                <br />
                <span className="text-base-content/60">
                  I have read and understand the shift requirements, camp dues, and participation expectations. I'm
                  excited to be part of a participatory camp!
                </span>
              </span>
            </label>
          )}
        </form.Field>
        {errors.acknowledged_expectations && (
          <p className="mt-1 text-error text-sm">{errors.acknowledged_expectations}</p>
        )}
      </fieldset>

      {/* Ready indicator */}
      {isAcknowledged && (
        <div className="rounded-lg border border-success/30 bg-success/10 p-3 text-center">
          <p className="font-medium text-sm text-success">Ready to continue to the application!</p>
        </div>
      )}
    </div>
  );
}
