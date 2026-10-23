"use client";

import { useState } from "react";

import { useRouter } from "next/navigation";

import type { SapMutationResult } from "./actions";

interface SapOverallAllocationFormProps {
  year: number;
  defaultTotal: number;
  defaultNotes: string;
  updateAction: (formData: FormData) => Promise<SapMutationResult>;
}

export function SapOverallAllocationForm({
  year,
  defaultTotal,
  defaultNotes,
  updateAction,
}: SapOverallAllocationFormProps) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [isPending, setIsPending] = useState(false);

  async function handleSubmit(formData: FormData) {
    setError(null);
    setIsPending(true);
    try {
      const result = await updateAction(formData);
      if (result.error) {
        setError(result.error);
        return;
      }
      router.refresh();
    } catch {
      setError("Failed to update allocation. Please try again.");
    } finally {
      setIsPending(false);
    }
  }

  return (
    <form action={handleSubmit} className="grid grid-cols-1 gap-4 sm:flex sm:flex-wrap sm:items-end">
      {error && (
        <div role="alert" className="alert alert-error w-full">
          <span>{error}</span>
        </div>
      )}
      <input type="hidden" name="year" value={year} />
      <fieldset className="fieldset">
        <label className="fieldset-legend" htmlFor="sap-total-allocated">
          Total SAPs Allocated
        </label>
        <input
          id="sap-total-allocated"
          type="number"
          name="totalAllocated"
          defaultValue={defaultTotal}
          min="0"
          className="input input-bordered w-24 bg-base-200"
        />
      </fieldset>
      <fieldset className="fieldset flex-1">
        <label className="fieldset-legend" htmlFor="sap-notes">
          Notes
        </label>
        <input
          id="sap-notes"
          type="text"
          name="notes"
          defaultValue={defaultNotes}
          placeholder="e.g., Per placement confirmation email"
          className="input input-bordered w-full bg-base-200"
        />
      </fieldset>
      <button type="submit" className="btn btn-primary" disabled={isPending}>
        {isPending ? "Saving…" : "Update Allocation"}
      </button>
    </form>
  );
}
