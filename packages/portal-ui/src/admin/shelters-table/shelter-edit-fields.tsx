"use client";

import type { JSX } from "react";

import { DIMENSIONED_SHELTER_TYPES } from "@playa-os/portal-data/contracts/shelters";

import type { Shelter } from "./types";

export interface ShelterEditFormState {
  name: string;
  max_occupants: number;
  rv_length_ft: number | null;
  rv_amperage: number | null;
  shelter_length_ft: number | null;
  shelter_width_ft: number | null;
  shelter_height_ft: number | null;
  needs_power: boolean;
  needs_pumping: boolean;
  shelter_description: string;
}

export function ShelterEditFields({
  shelter,
  editForm,
  setEditForm,
}: {
  shelter: Shelter;
  editForm: ShelterEditFormState;
  setEditForm: (updater: (f: ShelterEditFormState) => ShelterEditFormState) => void;
}): JSX.Element {
  return (
    <div className="space-y-2">
      <input
        type="text"
        className="input input-bordered input-sm w-full"
        placeholder="e.g., Shiftpod 1"
        value={editForm.name}
        onChange={(e) => setEditForm((f) => ({ ...f, name: e.target.value }))}
      />
      {(shelter.shelter_type === "rv" || shelter.shelter_type === "trailer") && (
        <div className="flex gap-2">
          <input
            type="number"
            className="input input-bordered input-sm w-20"
            placeholder="Length"
            value={editForm.rv_length_ft ?? ""}
            onChange={(e) =>
              setEditForm((f) => ({
                ...f,
                rv_length_ft: e.target.value ? parseInt(e.target.value, 10) : null,
              }))
            }
          />
          <span className="self-center text-sm">ft</span>
          <input
            type="number"
            className="input input-bordered input-sm w-16"
            placeholder="Amps"
            value={editForm.rv_amperage ?? ""}
            onChange={(e) =>
              setEditForm((f) => ({
                ...f,
                rv_amperage: e.target.value ? parseInt(e.target.value, 10) : null,
              }))
            }
          />
          <span className="self-center text-sm">A</span>
        </div>
      )}
      {DIMENSIONED_SHELTER_TYPES.includes(shelter.shelter_type as (typeof DIMENSIONED_SHELTER_TYPES)[number]) && (
        <div className="flex gap-2">
          <input
            type="number"
            className="input input-bordered input-sm w-16"
            placeholder="L"
            min="1"
            max="100"
            value={editForm.shelter_length_ft ?? ""}
            onChange={(e) =>
              setEditForm((f) => ({
                ...f,
                shelter_length_ft: e.target.value ? parseFloat(e.target.value) : null,
              }))
            }
          />
          <span className="self-center text-xs">×</span>
          <input
            type="number"
            className="input input-bordered input-sm w-16"
            placeholder="W"
            min="1"
            max="100"
            value={editForm.shelter_width_ft ?? ""}
            onChange={(e) =>
              setEditForm((f) => ({
                ...f,
                shelter_width_ft: e.target.value ? parseFloat(e.target.value) : null,
              }))
            }
          />
          <span className="self-center text-xs">×</span>
          <input
            type="number"
            className="input input-bordered input-sm w-16"
            placeholder="H"
            min="1"
            max="100"
            value={editForm.shelter_height_ft ?? ""}
            onChange={(e) =>
              setEditForm((f) => ({
                ...f,
                shelter_height_ft: e.target.value ? parseFloat(e.target.value) : null,
              }))
            }
          />
          <span className="self-center text-sm">ft</span>
        </div>
      )}
      {["car", "truck", "van"].includes(shelter.shelter_type) && (
        <div className="flex gap-3">
          <label className="label cursor-pointer gap-1">
            <input
              type="checkbox"
              className="checkbox checkbox-primary checkbox-xs"
              checked={editForm.needs_power}
              onChange={(e) => setEditForm((f) => ({ ...f, needs_power: e.target.checked }))}
            />
            <span className="text-xs">Power</span>
          </label>
          <label className="label cursor-pointer gap-1">
            <input
              type="checkbox"
              className="checkbox checkbox-primary checkbox-xs"
              checked={editForm.needs_pumping}
              onChange={(e) => setEditForm((f) => ({ ...f, needs_pumping: e.target.checked }))}
            />
            <span className="text-xs">Pumping</span>
          </label>
        </div>
      )}
      {shelter.shelter_type === "other" && (
        <input
          type="text"
          className="input input-bordered input-sm w-full"
          placeholder="Describe shelter..."
          value={editForm.shelter_description}
          onChange={(e) => setEditForm((f) => ({ ...f, shelter_description: e.target.value }))}
        />
      )}
    </div>
  );
}
