"use client";

import { Fragment, useMemo, useState } from "react";

import { DIMENSIONED_SHELTER_TYPES } from "@playa-os/portal-data/contracts/shelters";
import type { Result } from "@playa-os/portal-infra/errors/result";
import { Button } from "@playaos/ui-kit";
import { Pencil, Trash2, X } from "lucide-react";

export interface SheltersTableActions {
  updateShelter: (
    shelterId: string,
    data: {
      name?: string | null;
      max_occupants?: number;
      rv_length_ft?: number | null;
      rv_amperage?: number | null;
      shelter_length_ft?: number | null;
      shelter_width_ft?: number | null;
      shelter_height_ft?: number | null;
      needs_power?: boolean;
      needs_pumping?: boolean;
      shelter_description?: string | null;
    },
  ) => Promise<Result<unknown>>;
  approveShelterAssignment: (assignmentId: string) => Promise<Result<unknown>>;
  removeShelterAssignment: (assignmentId: string) => Promise<Result<unknown>>;
  adminDeleteShelter: (shelterId: string) => Promise<Result<unknown>>;
}

interface ShelterMember {
  assignment_id: string;
  id: string;
  name: string;
  is_owner: boolean;
  status: string;
}

interface Shelter {
  id: string;
  name: string | null;
  shelter_type: string;
  rv_length_ft: number | null;
  rv_amperage: number | null;
  shelter_length_ft: number | null;
  shelter_width_ft: number | null;
  shelter_height_ft: number | null;
  needs_power: boolean;
  needs_pumping: boolean;
  shelter_description: string | null;
  max_occupants: number;
  rv_dues_paid: boolean | null;
  owner_name: string;
  members: ShelterMember[];
}

interface SheltersTableProps {
  shelters: Shelter[];
  actions: SheltersTableActions;
}

const SHELTER_TYPE_LABELS: Record<string, string> = {
  rv: "RV (Motorhome)",
  trailer: "Trailer",
  tent: "Tent",
  shiftpod: "Shiftpod",
  hexayurt: "Hexayurt",
  car: "Car",
  truck: "Truck",
  van: "Van",
  other: "Other",
};

const TYPE_DISPLAY_ORDER = ["rv", "trailer", "shiftpod", "tent", "hexayurt", "car", "truck", "van", "other"];

export function SheltersTable({ shelters, actions }: SheltersTableProps) {
  const [loading, setLoading] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [editForm, setEditForm] = useState<{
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
  }>({
    name: "",
    max_occupants: 1,
    rv_length_ft: null,
    rv_amperage: null,
    shelter_length_ft: null,
    shelter_width_ft: null,
    shelter_height_ft: null,
    needs_power: false,
    needs_pumping: false,
    shelter_description: "",
  });

  const groupedShelters = useMemo(() => {
    const groups = new Map<string, Shelter[]>();
    for (const shelter of shelters) {
      const type = shelter.shelter_type || "other";
      if (!groups.has(type)) groups.set(type, []);
      groups.get(type)?.push(shelter);
    }
    return TYPE_DISPLAY_ORDER.filter((type) => groups.has(type)).map((type) => ({
      type,
      label: SHELTER_TYPE_LABELS[type] || type,
      shelters: groups.get(type) || [],
    }));
  }, [shelters]);

  function startEditing(shelter: Shelter) {
    setEditingId(shelter.id);
    setEditForm({
      name: shelter.name || "",
      max_occupants: shelter.max_occupants,
      rv_length_ft: shelter.rv_length_ft,
      rv_amperage: shelter.rv_amperage,
      shelter_length_ft: shelter.shelter_length_ft,
      shelter_width_ft: shelter.shelter_width_ft,
      shelter_height_ft: shelter.shelter_height_ft,
      needs_power: shelter.needs_power,
      needs_pumping: shelter.needs_pumping,
      shelter_description: shelter.shelter_description || "",
    });
  }

  async function handleSaveEdit(shelter: Shelter) {
    setLoading(shelter.id);
    setActionError(null);
    try {
      const result = await actions.updateShelter(shelter.id, {
        name: editForm.name || null,
        max_occupants: editForm.max_occupants,
        rv_length_ft: editForm.rv_length_ft,
        rv_amperage: editForm.rv_amperage,
        shelter_length_ft: editForm.shelter_length_ft,
        shelter_width_ft: editForm.shelter_width_ft,
        shelter_height_ft: editForm.shelter_height_ft,
        needs_power: editForm.needs_power,
        needs_pumping: editForm.needs_pumping,
        shelter_description: editForm.shelter_description || null,
      });
      if (result.success) {
        setEditingId(null);
      } else {
        setActionError(result.error ?? "Failed to update shelter");
      }
    } finally {
      setLoading(null);
    }
  }

  async function handleApprove(assignmentId: string) {
    setLoading(assignmentId);
    setActionError(null);
    try {
      const result = await actions.approveShelterAssignment(assignmentId);
      if (!result.success) setActionError(result.error ?? "Failed to approve assignment");
    } finally {
      setLoading(null);
    }
  }

  async function handleRemove(assignmentId: string) {
    setLoading(assignmentId);
    setActionError(null);
    try {
      const result = await actions.removeShelterAssignment(assignmentId);
      if (!result.success) setActionError(result.error ?? "Failed to remove assignment");
    } finally {
      setLoading(null);
    }
  }

  async function handleDeleteShelter(shelterId: string) {
    setLoading(shelterId);
    setActionError(null);
    try {
      const result = await actions.adminDeleteShelter(shelterId);
      if (result.success) {
        setDeletingId(null);
      } else {
        setActionError(result.error ?? "Failed to delete shelter");
      }
    } finally {
      setLoading(null);
    }
  }

  return (
    <div className="flex flex-col gap-3">
      {actionError && (
        <div role="alert" className="alert alert-error">
          <span>{actionError}</span>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => setActionError(null)}
            aria-label="Dismiss error"
          >
            Dismiss
          </Button>
        </div>
      )}
      <div className="overflow-x-auto">
        <table className="table">
          <thead>
            <tr>
              <th>Shelter</th>
              <th>Type</th>
              <th>Owner</th>
              <th>Occupants</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            {groupedShelters.map(({ type, label, shelters: typeShelters }) => (
              <Fragment key={type}>
                <tr>
                  <td colSpan={5} className="bg-base-200/50 pt-4 pb-2">
                    <span className="font-semibold text-sm">{label}</span>
                    <span className="ml-2 text-base-content/50 text-xs">({typeShelters.length})</span>
                  </td>
                </tr>
                {typeShelters.map((shelter) => (
                  <tr key={shelter.id}>
                    <td>
                      {editingId === shelter.id ? (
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
                          {DIMENSIONED_SHELTER_TYPES.includes(
                            shelter.shelter_type as (typeof DIMENSIONED_SHELTER_TYPES)[number],
                          ) && (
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
                      ) : (
                        <div>
                          <p className="font-medium">{shelter.name || "Unnamed"}</p>
                          {(shelter.shelter_type === "rv" || shelter.shelter_type === "trailer") && (
                            <p className="text-base-content/60 text-sm">
                              {shelter.rv_length_ft}ft • {shelter.rv_amperage}A
                            </p>
                          )}
                          {DIMENSIONED_SHELTER_TYPES.includes(
                            shelter.shelter_type as (typeof DIMENSIONED_SHELTER_TYPES)[number],
                          ) &&
                            shelter.shelter_length_ft && (
                              <p className="text-base-content/60 text-sm">
                                {shelter.shelter_length_ft}×{shelter.shelter_width_ft}×{shelter.shelter_height_ft}ft
                              </p>
                            )}
                          {["car", "truck", "van"].includes(shelter.shelter_type) &&
                            (shelter.needs_power || shelter.needs_pumping) && (
                              <p className="text-base-content/60 text-sm">
                                {shelter.needs_power && "Power"}
                                {shelter.needs_power && shelter.needs_pumping && " • "}
                                {shelter.needs_pumping && "Pumping"}
                              </p>
                            )}
                          {shelter.shelter_type === "other" && shelter.shelter_description && (
                            <p className="text-base-content/60 text-sm">{shelter.shelter_description}</p>
                          )}
                        </div>
                      )}
                    </td>
                    <td>
                      <div className="flex flex-col gap-1">
                        <span className="badge badge-outline">
                          {SHELTER_TYPE_LABELS[shelter.shelter_type] || shelter.shelter_type || "Unknown"}
                        </span>
                        {shelter.rv_dues_paid !== null && (
                          <span className={`badge badge-sm ${shelter.rv_dues_paid ? "badge-success" : "badge-error"}`}>
                            {shelter.rv_dues_paid ? "RV Dues Paid" : "RV Dues Unpaid"}
                          </span>
                        )}
                      </div>
                    </td>
                    <td>{shelter.owner_name}</td>
                    <td>
                      <div className="space-y-1">
                        {shelter.members.map((member) => (
                          <div key={member.id} className="flex items-center gap-2">
                            <span className="text-sm">{member.name}</span>
                            {member.is_owner && <span className="badge badge-secondary text-xs">Owner</span>}
                            {!member.is_owner && member.status === "pending" && (
                              <>
                                <span className="badge badge-outline text-xs">Pending</span>
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="sm"
                                  onClick={() => handleApprove(member.assignment_id)}
                                  disabled={loading === member.assignment_id}
                                >
                                  Approve
                                </Button>
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="sm"
                                  onClick={() => handleRemove(member.assignment_id)}
                                  disabled={loading === member.assignment_id}
                                >
                                  Remove
                                </Button>
                              </>
                            )}
                          </div>
                        ))}
                        {editingId === shelter.id ? (
                          <div className="flex items-center gap-1">
                            <span className="text-xs">Capacity:</span>
                            <input
                              type="number"
                              min="1"
                              className="input input-bordered input-xs w-14"
                              value={editForm.max_occupants}
                              onChange={(e) =>
                                setEditForm((f) => ({ ...f, max_occupants: parseInt(e.target.value, 10) || 1 }))
                              }
                            />
                          </div>
                        ) : (
                          <p className="text-base-content/60 text-xs">
                            {shelter.members.length}/{shelter.max_occupants} capacity
                          </p>
                        )}
                      </div>
                    </td>
                    <td>
                      {editingId === shelter.id ? (
                        <div className="flex gap-1">
                          <Button
                            type="button"
                            variant="primary"
                            size="sm"
                            onClick={() => handleSaveEdit(shelter)}
                            disabled={loading === shelter.id}
                          >
                            {loading === shelter.id ? "Saving..." : "Save"}
                          </Button>
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            onClick={() => setEditingId(null)}
                            disabled={loading === shelter.id}
                            aria-label="Cancel editing"
                          >
                            <X className="h-4 w-4" aria-hidden="true" />
                          </Button>
                        </div>
                      ) : deletingId === shelter.id ? (
                        <div className="flex gap-1">
                          <Button
                            type="button"
                            variant="error"
                            size="sm"
                            onClick={() => handleDeleteShelter(shelter.id)}
                            disabled={loading === shelter.id}
                          >
                            {loading === shelter.id ? "Deleting..." : "Confirm"}
                          </Button>
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            onClick={() => setDeletingId(null)}
                            disabled={loading === shelter.id}
                          >
                            Cancel
                          </Button>
                        </div>
                      ) : (
                        <div className="flex gap-1">
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            onClick={() => startEditing(shelter)}
                            aria-label={`Edit shelter ${shelter.name || shelter.owner_name}`}
                          >
                            <Pencil className="h-4 w-4" aria-hidden="true" />
                          </Button>
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            className="text-error"
                            onClick={() => setDeletingId(shelter.id)}
                            aria-label={`Delete shelter ${shelter.name || shelter.owner_name}`}
                          >
                            <Trash2 className="h-4 w-4" aria-hidden="true" />
                          </Button>
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
              </Fragment>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
