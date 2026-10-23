"use client";

import { useState } from "react";

import { useRouter } from "next/navigation";

import { format, parseISO } from "date-fns";

import type { SapMutationResult } from "./actions";

interface Member {
  id: string;
  name: string;
  email: string;
}

interface AvailableDay {
  date: string;
  remaining: number;
}

interface SapAssignmentFormProps {
  members: Member[];
  year: number;
  createAction: (formData: FormData) => Promise<SapMutationResult>;
  availableDays?: AvailableDay[];
}

export function SapAssignmentForm({ members, year, createAction, availableDays }: SapAssignmentFormProps) {
  const router = useRouter();
  const [isPending, setIsPending] = useState(false);
  const [isExpanded, setIsExpanded] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  async function handleSubmit(formData: FormData) {
    setFormError(null);
    setIsPending(true);
    try {
      const result = await createAction(formData);
      if (result.error) {
        setFormError(result.error);
        return;
      }
      setIsExpanded(false);
      router.refresh();
    } catch (error) {
      setFormError(error instanceof Error ? error.message : "Failed to assign SAP. Please try again.");
    } finally {
      setIsPending(false);
    }
  }

  if (!isExpanded) {
    return (
      <button type="button" className="btn btn-primary" onClick={() => setIsExpanded(true)}>
        + Assign SAP
      </button>
    );
  }

  return (
    <div className="card bg-base-100 shadow">
      <div className="card-body border-base-300 border-b">
        <h2 className="font-semibold text-lg">Assign New SAP</h2>
      </div>
      <div className="card-body">
        {formError && (
          <div role="alert" className="alert alert-error mb-4">
            <span>{formError}</span>
          </div>
        )}
        <form action={handleSubmit} className="space-y-4">
          <input type="hidden" name="year" value={year} />

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <fieldset className="fieldset">
              <label className="fieldset-legend" htmlFor="sap-user-id">
                Member *
              </label>
              <select id="sap-user-id" name="userId" required className="select select-bordered w-full bg-base-200">
                <option value="">Select member...</option>
                {members.map((member) => (
                  <option key={member.id} value={member.id}>
                    {member.name} ({member.email})
                  </option>
                ))}
              </select>
            </fieldset>

            <fieldset className="fieldset">
              <label className="fieldset-legend" htmlFor="sap-number">
                SAP Number
              </label>
              <input
                id="sap-number"
                type="text"
                name="sapNumber"
                placeholder={`e.g., SAP-${new Date().getFullYear()}-001`}
                className="input input-bordered w-full bg-base-200"
              />
            </fieldset>

            <fieldset className="fieldset">
              <label className="fieldset-legend" htmlFor="sap-vehicle-description">
                Build Role/Team
              </label>
              <input
                id="sap-vehicle-description"
                type="text"
                name="vehicleDescription"
                placeholder="e.g., Infrastructure Lead, Kitchen Setup"
                className="input input-bordered w-full bg-base-200"
              />
            </fieldset>

            <fieldset className="fieldset">
              <label className="fieldset-legend" htmlFor="sap-arrival-date">
                Playa Start Date
              </label>
              {availableDays && availableDays.length > 0 ? (
                <select id="sap-arrival-date" name="arrivalDate" className="select select-bordered w-full bg-base-200">
                  <option value="">Select access date...</option>
                  {availableDays.map((day) => (
                    <option key={day.date} value={day.date}>
                      {format(parseISO(day.date), "EEE, MMM d")} — {day.remaining} slot{day.remaining !== 1 ? "s" : ""}{" "}
                      remaining
                    </option>
                  ))}
                </select>
              ) : (
                <input
                  id="sap-arrival-date"
                  type="date"
                  name="arrivalDate"
                  className="input input-bordered w-full bg-base-200"
                />
              )}
            </fieldset>
          </div>

          <fieldset className="fieldset">
            <label className="fieldset-legend" htmlFor="sap-assign-notes">
              Notes
            </label>
            <textarea
              id="sap-assign-notes"
              name="notes"
              placeholder="Additional notes about this SAP assignment..."
              className="textarea textarea-bordered w-full bg-base-200"
              rows={2}
            />
          </fieldset>

          <div className="flex gap-2">
            <button type="submit" className="btn btn-primary" disabled={isPending}>
              {isPending ? "Assigning..." : "Assign SAP"}
            </button>
            <button
              type="button"
              className="btn btn-ghost"
              disabled={isPending}
              onClick={() => {
                setIsExpanded(false);
                setFormError(null);
              }}
            >
              Cancel
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
