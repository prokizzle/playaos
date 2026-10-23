"use client";

import { useState, useTransition } from "react";

import { useRouter } from "next/navigation";

import { Plus } from "lucide-react";

import type { Result } from "@/lib/errors/result";

export interface AddBikeFormActions {
  addBikeToInventory: (formData: FormData) => Promise<Result<void>>;
}

interface BikeTypeOption {
  id: string;
  name: string;
}

interface AddBikeFormProps {
  bikeTypes: BikeTypeOption[];
  actions: AddBikeFormActions;
}

export function AddBikeForm({ bikeTypes, actions }: AddBikeFormProps) {
  const [isPending, startTransition] = useTransition();
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const router = useRouter();

  function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const formData = new FormData(form);

    setMessage(null);
    setError(null);

    startTransition(async () => {
      const result = await actions.addBikeToInventory(formData);
      if (result.success) {
        form.reset();
        setMessage("Bike added to fleet.");
        router.refresh();
      } else {
        setError(result.error);
      }
    });
  }

  return (
    <form onSubmit={handleSubmit} className="grid grid-cols-1 gap-4 sm:flex sm:flex-wrap sm:items-end">
      <fieldset className="fieldset sm:w-36">
        <label className="fieldset-legend" htmlFor="bike-id">
          Bike ID
        </label>
        <input
          id="bike-id"
          name="bike_id"
          type="text"
          className="input input-bordered w-full bg-base-200"
          placeholder="B-104"
          maxLength={20}
          required
        />
      </fieldset>

      <fieldset className="fieldset sm:w-44">
        <label className="fieldset-legend" htmlFor="bike-type">
          Type
        </label>
        <select id="bike-type" name="type_id" className="select select-bordered w-full bg-base-200" required>
          <option value="">Select type</option>
          {bikeTypes.map((type) => (
            <option key={type.id} value={type.id}>
              {type.name}
            </option>
          ))}
        </select>
      </fieldset>

      <fieldset className="fieldset min-w-0 flex-1 sm:min-w-72">
        <label className="fieldset-legend" htmlFor="bike-notes">
          Notes
        </label>
        <input
          id="bike-notes"
          name="notes"
          type="text"
          className="input input-bordered w-full bg-base-200"
          placeholder="Basket, lock combo, maintenance notes"
          maxLength={500}
        />
      </fieldset>

      <button type="submit" className="btn btn-primary btn-sm sm:mb-1" disabled={isPending || bikeTypes.length === 0}>
        <Plus className="h-4 w-4" />
        {isPending ? "Adding..." : "Add Bike"}
      </button>

      {(message || error) && (
        <div role="alert" className={`alert text-sm sm:basis-full ${error ? "alert-error" : "alert-success"}`}>
          <span>{error ?? message}</span>
        </div>
      )}
    </form>
  );
}
