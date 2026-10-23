"use client";

import { Fragment, type JSX, useMemo, useState } from "react";

import { useRouter } from "next/navigation";

import { ChevronDown, ChevronRight, Pencil, Trash2, X } from "lucide-react";

import type { ShelterAssignmentStatus } from "@/lib/contracts/shelters";
import { DIMENSIONED_SHELTER_TYPES, SHELTER_TYPE_DISPLAY_ORDER, SHELTER_TYPE_LABELS } from "@/lib/contracts/shelters";
import type { Result } from "@/lib/errors/result";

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

export interface MemberOption {
  id: string;
  name: string;
}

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
  ) => Promise<Result<{ feesRecalculated: boolean }>>;
  adminDeleteShelter: (shelterId: string) => Promise<Result<void>>;
  removeShelterAssignment: (assignmentId: string) => Promise<Result<void>>;
  adminAssignToShelter: (
    shelterId: string,
    userId: string,
    options?: { forceOverCapacity?: boolean },
  ) => Promise<Result<void>>;
  adminTransferOwnership: (shelterId: string, newOwnerUserId: string) => Promise<Result<void>>;
  adminSetAssignmentStatus: (assignmentId: string, status: ShelterAssignmentStatus) => Promise<Result<void>>;
}

interface SheltersTableProps {
  shelters: Shelter[];
  memberOptions?: MemberOption[];
  actions: SheltersTableActions;
}

function isCapacityError(error: string): boolean {
  return error.toLowerCase().includes("capacity");
}

function isConfirmableStatus(status: string): boolean {
  return status === "pending" || status === "invited";
}

export function SheltersTable({ shelters, memberOptions = [], actions }: SheltersTableProps): JSX.Element {
  const router = useRouter();
  const [loading, setLoading] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [expandedIds, setExpandedIds] = useState<Set<string>>(new Set());
  const [addingShelterId, setAddingShelterId] = useState<string | null>(null);
  const [selectedMemberId, setSelectedMemberId] = useState("");
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionSuccess, setActionSuccess] = useState<string | null>(null);
  const [pendingForce, setPendingForce] = useState<{
    shelterId: string;
    userId: string;
    error: string;
  } | null>(null);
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

  const toggleExpanded = (id: string) => {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  };

  const groupedShelters = useMemo(() => {
    const groups = new Map<string, Shelter[]>();
    for (const shelter of shelters) {
      const type = shelter.shelter_type || "other";
      if (!groups.has(type)) groups.set(type, []);
      groups.get(type)?.push(shelter);
    }
    return SHELTER_TYPE_DISPLAY_ORDER.filter((type) => groups.has(type)).map((type) => ({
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
    setActionSuccess(null);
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
    setLoading(null);
    if (!result.success) {
      setActionError(result.error);
      return;
    }
    if (result.data.feesRecalculated) {
      setActionSuccess("RV addon fees were recalculated for the shelter owner.");
    }
    setEditingId(null);
    router.refresh();
  }

  async function handleConfirm(assignmentId: string) {
    setLoading(assignmentId);
    setActionError(null);
    setActionSuccess(null);
    // Prefer set-status; approve is equivalent for pending → confirmed
    const result = await actions.adminSetAssignmentStatus(assignmentId, "confirmed");
    setLoading(null);
    if (!result.success) {
      setActionError(result.error);
      return;
    }
    router.refresh();
  }

  async function handleRemove(assignmentId: string) {
    setLoading(assignmentId);
    setActionError(null);
    setActionSuccess(null);
    const result = await actions.removeShelterAssignment(assignmentId);
    setLoading(null);
    if (!result.success) {
      setActionError(result.error);
      return;
    }
    router.refresh();
  }

  async function handleMakeOwner(shelterId: string, userId: string) {
    setLoading(`owner-${userId}`);
    setActionError(null);
    setActionSuccess(null);
    const result = await actions.adminTransferOwnership(shelterId, userId);
    setLoading(null);
    if (!result.success) {
      setActionError(result.error);
      return;
    }
    router.refresh();
  }

  async function handleAssign(shelterId: string, userId: string, forceOverCapacity = false) {
    setLoading(`assign-${shelterId}`);
    setActionError(null);
    setActionSuccess(null);
    setPendingForce(null);
    const result = await actions.adminAssignToShelter(shelterId, userId, { forceOverCapacity });
    setLoading(null);
    if (!result.success) {
      if (!forceOverCapacity && isCapacityError(result.error)) {
        setPendingForce({ shelterId, userId, error: result.error });
        return;
      }
      setActionError(result.error);
      return;
    }
    setAddingShelterId(null);
    setSelectedMemberId("");
    router.refresh();
  }

  async function handleDeleteShelter(shelterId: string) {
    setLoading(shelterId);
    setActionError(null);
    setActionSuccess(null);
    const result = await actions.adminDeleteShelter(shelterId);
    setLoading(null);
    if (!result.success) {
      setActionError(result.error);
      return;
    }
    setDeletingId(null);
    router.refresh();
  }

  function availableMembersFor(shelter: Shelter): MemberOption[] {
    const assignedIds = new Set(shelter.members.map((m) => m.id).filter(Boolean));
    return memberOptions.filter((m) => !assignedIds.has(m.id));
  }

  return (
    <div className="overflow-x-auto">
      {actionError && (
        <div role="alert" className="alert alert-error m-4">
          <span>{actionError}</span>
          <button type="button" className="btn btn-ghost btn-xs" onClick={() => setActionError(null)}>
            Dismiss
          </button>
        </div>
      )}
      {actionSuccess && (
        <div role="status" className="alert alert-success m-4">
          <span>{actionSuccess}</span>
          <button type="button" className="btn btn-ghost btn-xs" onClick={() => setActionSuccess(null)}>
            Dismiss
          </button>
        </div>
      )}
      {pendingForce && (
        <div role="alert" className="alert alert-warning m-4">
          <div className="flex-1">
            <p className="text-sm">{pendingForce.error}</p>
            <p className="text-xs">Assign this member anyway?</p>
          </div>
          <div className="flex gap-2">
            <button
              type="button"
              className="btn btn-warning btn-xs"
              onClick={() => handleAssign(pendingForce.shelterId, pendingForce.userId, true)}
              disabled={loading === `assign-${pendingForce.shelterId}`}
            >
              Force assign
            </button>
            <button type="button" className="btn btn-ghost btn-xs" onClick={() => setPendingForce(null)}>
              Cancel
            </button>
          </div>
        </div>
      )}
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
                          className="input input-bordered input-sm w-full bg-base-200"
                          placeholder="e.g., Shiftpod 1"
                          value={editForm.name}
                          onChange={(e) => setEditForm((f) => ({ ...f, name: e.target.value }))}
                        />
                        {(shelter.shelter_type === "rv" || shelter.shelter_type === "trailer") && (
                          <div className="flex gap-2">
                            <input
                              type="number"
                              className="input input-bordered input-sm w-20 bg-base-200"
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
                              className="input input-bordered input-sm w-16 bg-base-200"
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
                              className="input input-bordered input-sm w-16 bg-base-200"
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
                              className="input input-bordered input-sm w-16 bg-base-200"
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
                              className="input input-bordered input-sm w-16 bg-base-200"
                              placeholder="H"
                              min="1"
                              max="100"
                              required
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
                            className="input input-bordered input-sm w-full bg-base-200"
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
                        {SHELTER_TYPE_LABELS[shelter.shelter_type as keyof typeof SHELTER_TYPE_LABELS] ??
                          shelter.shelter_type}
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
                    {editingId === shelter.id ? (
                      <div className="flex items-center gap-1">
                        <span className="text-xs">Capacity:</span>
                        <input
                          type="number"
                          min="1"
                          className="input input-bordered input-xs w-14 bg-base-200"
                          value={editForm.max_occupants}
                          onChange={(e) =>
                            setEditForm((f) => ({ ...f, max_occupants: parseInt(e.target.value, 10) || 1 }))
                          }
                        />
                      </div>
                    ) : (
                      <div>
                        <button
                          type="button"
                          className="flex items-center gap-1 text-sm hover:text-primary"
                          onClick={() => toggleExpanded(shelter.id)}
                          aria-expanded={expandedIds.has(shelter.id)}
                          aria-controls={`occupants-${shelter.id}`}
                          aria-label={`${expandedIds.has(shelter.id) ? "Collapse" : "Expand"} occupants for ${shelter.name ?? "shelter"}`}
                        >
                          {expandedIds.has(shelter.id) ? (
                            <ChevronDown className="h-3 w-3" />
                          ) : (
                            <ChevronRight className="h-3 w-3" />
                          )}
                          <span>
                            {shelter.members.length}/{shelter.max_occupants}
                          </span>
                          {shelter.members.some((m) => isConfirmableStatus(m.status)) && (
                            <span className="badge badge-sm badge-warning">Pending</span>
                          )}
                        </button>
                        {expandedIds.has(shelter.id) && (
                          <div id={`occupants-${shelter.id}`} className="mt-2 space-y-2 pl-4">
                            {shelter.members.length === 0 ? (
                              <p className="text-base-content/40 text-xs italic">No occupants</p>
                            ) : (
                              shelter.members.map((member) => (
                                <div key={member.assignment_id} className="flex flex-wrap items-center gap-2">
                                  <span className="text-sm">{member.name}</span>
                                  {member.is_owner && <span className="badge badge-secondary badge-sm">Owner</span>}
                                  {isConfirmableStatus(member.status) && (
                                    <span className="badge badge-outline badge-sm capitalize">{member.status}</span>
                                  )}
                                  {isConfirmableStatus(member.status) && (
                                    <button
                                      type="button"
                                      className="btn btn-ghost btn-xs"
                                      onClick={() => handleConfirm(member.assignment_id)}
                                      disabled={loading === member.assignment_id}
                                    >
                                      Confirm
                                    </button>
                                  )}
                                  {!member.is_owner && member.id && (
                                    <button
                                      type="button"
                                      className="btn btn-ghost btn-xs"
                                      onClick={() => handleMakeOwner(shelter.id, member.id)}
                                      disabled={loading === `owner-${member.id}`}
                                    >
                                      Make owner
                                    </button>
                                  )}
                                  <button
                                    type="button"
                                    className="btn btn-ghost btn-xs text-error"
                                    onClick={() => handleRemove(member.assignment_id)}
                                    disabled={loading === member.assignment_id}
                                  >
                                    Remove
                                  </button>
                                </div>
                              ))
                            )}
                            {memberOptions.length > 0 && (
                              <div className="pt-1">
                                {addingShelterId === shelter.id ? (
                                  <div className="flex flex-wrap items-center gap-2">
                                    <select
                                      className="select select-bordered select-xs w-full max-w-xs bg-base-200"
                                      value={selectedMemberId}
                                      onChange={(e) => setSelectedMemberId(e.target.value)}
                                      aria-label={`Add member to ${shelter.name ?? "shelter"}`}
                                    >
                                      <option value="">Select member…</option>
                                      {availableMembersFor(shelter).map((m) => (
                                        <option key={m.id} value={m.id}>
                                          {m.name}
                                        </option>
                                      ))}
                                    </select>
                                    <button
                                      type="button"
                                      className="btn btn-primary btn-xs"
                                      disabled={!selectedMemberId || loading === `assign-${shelter.id}`}
                                      onClick={() => handleAssign(shelter.id, selectedMemberId)}
                                    >
                                      Assign
                                    </button>
                                    <button
                                      type="button"
                                      className="btn btn-ghost btn-xs"
                                      onClick={() => {
                                        setAddingShelterId(null);
                                        setSelectedMemberId("");
                                        setPendingForce(null);
                                      }}
                                    >
                                      Cancel
                                    </button>
                                  </div>
                                ) : (
                                  <button
                                    type="button"
                                    className="btn btn-ghost btn-xs"
                                    onClick={() => {
                                      setAddingShelterId(shelter.id);
                                      setSelectedMemberId("");
                                      setExpandedIds((prev) => new Set(prev).add(shelter.id));
                                    }}
                                  >
                                    Add member
                                  </button>
                                )}
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    )}
                  </td>
                  <td>
                    {editingId === shelter.id ? (
                      <div className="flex gap-1">
                        <button
                          type="button"
                          className="btn btn-primary btn-sm"
                          onClick={() => handleSaveEdit(shelter)}
                          disabled={loading === shelter.id}
                        >
                          {loading === shelter.id ? "Saving..." : "Save"}
                        </button>
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          onClick={() => setEditingId(null)}
                          disabled={loading === shelter.id}
                        >
                          <X className="h-4 w-4" />
                        </button>
                      </div>
                    ) : deletingId === shelter.id ? (
                      <div className="flex gap-1">
                        <button
                          type="button"
                          className="btn btn-error btn-sm"
                          onClick={() => handleDeleteShelter(shelter.id)}
                          disabled={loading === shelter.id}
                        >
                          {loading === shelter.id ? "Deleting..." : "Confirm"}
                        </button>
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          onClick={() => setDeletingId(null)}
                          disabled={loading === shelter.id}
                        >
                          Cancel
                        </button>
                      </div>
                    ) : (
                      <div className="flex gap-1">
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          aria-label={`Edit ${shelter.name ?? "shelter"}`}
                          onClick={() => startEditing(shelter)}
                        >
                          <Pencil className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm text-error"
                          aria-label={`Delete ${shelter.name ?? "shelter"}`}
                          onClick={() => setDeletingId(shelter.id)}
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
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
  );
}
