"use client";

import { useState } from "react";

import type { Result } from "@playa-os/portal-infra/errors/result";
import { Button } from "@playaos/ui-kit";
import { format, parseISO } from "date-fns";

interface Member {
  id: string;
  name: string;
  email: string | null;
}

interface AvailableDay {
  date: string;
  remaining: number;
}

interface SapAssignmentFormProps {
  members: Member[];
  year: number;
  createAction: (formData: FormData) => Promise<Result<void>>;
  availableDays?: AvailableDay[];
}

export function SapAssignmentForm({ members, year, createAction, availableDays }: SapAssignmentFormProps) {
  const [isPending, setIsPending] = useState(false);
  const [isExpanded, setIsExpanded] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(formData: FormData) {
    setIsPending(true);
    setError(null);
    try {
      const result = await createAction(formData);
      if (!result.success) {
        setError(result.error ?? "Failed to assign SAP");
        return;
      }
      setIsExpanded(false);
    } catch {
      setError("Failed to assign SAP");
    } finally {
      setIsPending(false);
    }
  }

  if (!isExpanded) {
    return (
      <Button variant="primary" onClick={() => setIsExpanded(true)}>
        + Assign SAP
      </Button>
    );
  }

  return (
    <div className="card bg-base-100 shadow">
      <div className="border-base-300 border-b p-6">
        <h2 className="font-semibold text-lg">Assign New SAP</h2>
      </div>
      <div className="p-6">
        {error && (
          <div role="alert" className="alert alert-error mb-4">
            <span>{error}</span>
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
                    {member.name}
                    {member.email ? ` (${member.email})` : ""}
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
                placeholder={`e.g., SAP-${year}-001`}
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
            <Button variant="primary" type="submit" loading={isPending}>
              {isPending ? "Assigning..." : "Assign SAP"}
            </Button>
            <Button variant="ghost" onClick={() => setIsExpanded(false)}>
              Cancel
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
}
