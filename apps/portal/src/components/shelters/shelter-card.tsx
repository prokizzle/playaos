"use client";

import { useState } from "react";

import { DIMENSIONED_SHELTER_TYPES } from "@playa-os/portal-data/contracts/shelters";
import type { Result } from "@playa-os/portal-infra/errors";
import { Pencil, Trash2, UserPlus, X } from "lucide-react";

import { InviteMemberForm, type InviteMemberFormActions } from "./invite-member-form";

interface ShelterMember {
  id: string;
  name: string;
  is_owner: boolean;
  assignment_id?: string;
  status?: string;
}

export interface ShelterCardActions {
  join: (shelterId: string) => Promise<Result<void>>;
  leave: (assignmentId: string) => Promise<Result<void>>;
  update?: (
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
  ) => Promise<Result<void>>;
  invite?: InviteMemberFormActions;
  delete?: (shelterId: string) => Promise<Result<void>>;
}

interface ShelterCardProps {
  shelter: {
    id: string;
    name: string | null;
    shelter_type: string;
    rv_length_ft: number | null;
    rv_amperage: number | null;
    shelter_length_ft?: number | null;
    shelter_width_ft?: number | null;
    shelter_height_ft?: number | null;
    needs_power?: boolean | null;
    needs_pumping?: boolean | null;
    shelter_description?: string | null;
    max_occupants: number;
    pod?: { name: string } | null;
    members: ShelterMember[];
  };
  currentMemberId: string;
  mode: "view" | "join";
  actions: ShelterCardActions;
}

export function ShelterCard({ shelter, currentMemberId, mode, actions }: ShelterCardProps) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isEditing, setIsEditing] = useState(false);
  const [showInvite, setShowInvite] = useState(false);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [editForm, setEditForm] = useState({
    name: shelter.name || "",
    max_occupants: shelter.max_occupants,
    rv_length_ft: shelter.rv_length_ft,
    rv_amperage: shelter.rv_amperage,
    shelter_length_ft: shelter.shelter_length_ft ?? (null as number | null),
    shelter_width_ft: shelter.shelter_width_ft ?? (null as number | null),
    shelter_height_ft: shelter.shelter_height_ft ?? (null as number | null),
    needs_power: shelter.needs_power ?? false,
    needs_pumping: shelter.needs_pumping ?? false,
    shelter_description: shelter.shelter_description ?? "",
  });

  const owner = shelter.members.find((m) => m.is_owner);
  const isMember = shelter.members.some((m) => m.id === currentMemberId);
  const isOwner = shelter.members.some((m) => m.id === currentMemberId && m.is_owner);
  const isFull = shelter.members.length >= shelter.max_occupants;

  const currentMemberAssignment = shelter.members.find((m) => m.id === currentMemberId);

  const shelterTypeLabels: Record<string, string> = {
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

  async function handleJoin() {
    setLoading(true);
    setError(null);
    const result = await actions.join(shelter.id);
    if (!result.success) setError(result.error);
    setLoading(false);
  }

  async function handleLeave() {
    if (!currentMemberAssignment?.assignment_id) return;
    setLoading(true);
    setError(null);
    const result = await actions.leave(currentMemberAssignment.assignment_id);
    if (!result.success) setError(result.error);
    setLoading(false);
  }

  async function handleUpdate() {
    if (!actions.update) return;
    setLoading(true);
    setError(null);
    const result = await actions.update(shelter.id, {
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
    if (!result.success) {
      setError(result.error);
    } else {
      setIsEditing(false);
    }
    setLoading(false);
  }

  async function handleDelete() {
    if (!actions.delete) return;
    setLoading(true);
    setError(null);
    const result = await actions.delete(shelter.id);
    if (!result.success) {
      setError(result.error);
      setConfirmingDelete(false);
    }
    setLoading(false);
  }

  return (
    <div className="card bg-base-100 shadow-sm">
      <div className="card-body">
        {isEditing ? (
          // Edit mode
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="card-title text-lg">Edit Shelter</h2>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setIsEditing(false)}>
                <X className="h-4 w-4" />
              </button>
            </div>

            <fieldset className="fieldset">
              <label className="fieldset-legend" htmlFor="shelter-name">
                Shelter Name
              </label>
              <input
                id="shelter-name"
                type="text"
                className="input input-bordered w-full"
                placeholder="e.g., Shiftpod 1, Blue Hexayurt"
                value={editForm.name}
                onChange={(e) => setEditForm((f) => ({ ...f, name: e.target.value }))}
              />
            </fieldset>

            <fieldset className="fieldset">
              <label className="fieldset-legend" htmlFor="max-occupants">
                Max Occupants
              </label>
              <input
                id="max-occupants"
                type="number"
                min="1"
                className="input input-bordered w-full"
                value={editForm.max_occupants}
                onChange={(e) => setEditForm((f) => ({ ...f, max_occupants: parseInt(e.target.value, 10) || 1 }))}
              />
            </fieldset>

            {(shelter.shelter_type === "rv" || shelter.shelter_type === "trailer") && (
              <div className="grid grid-cols-2 gap-4">
                <fieldset className="fieldset">
                  <label className="fieldset-legend" htmlFor="rv-length">
                    RV/Trailer Length (ft)
                  </label>
                  <input
                    id="rv-length"
                    type="number"
                    className="input input-bordered w-full"
                    value={editForm.rv_length_ft ?? ""}
                    onChange={(e) =>
                      setEditForm((f) => ({
                        ...f,
                        rv_length_ft: e.target.value ? parseInt(e.target.value, 10) : null,
                      }))
                    }
                  />
                </fieldset>
                <fieldset className="fieldset">
                  <label className="fieldset-legend" htmlFor="rv-amperage">
                    Amperage
                  </label>
                  <input
                    id="rv-amperage"
                    type="number"
                    className="input input-bordered w-full"
                    value={editForm.rv_amperage ?? ""}
                    onChange={(e) =>
                      setEditForm((f) => ({
                        ...f,
                        rv_amperage: e.target.value ? parseInt(e.target.value, 10) : null,
                      }))
                    }
                  />
                </fieldset>
              </div>
            )}

            {DIMENSIONED_SHELTER_TYPES.includes(shelter.shelter_type as (typeof DIMENSIONED_SHELTER_TYPES)[number]) && (
              <>
                <div className="rounded-lg border border-warning/30 bg-warning/10 p-3 text-sm">
                  <p className="font-medium text-warning-content">Size Constraints</p>
                  <p className="mt-1 text-base-content/70">
                    Tents / Shiftpods / cars camping need to fit beneath our 8&apos; tall shade structure, and between
                    the poles which are every 10&apos;. Expedition size Shiftpods fit, but reach out before bringing a
                    massive bell tent or Shiftpod XL!
                  </p>
                </div>
                <div className="grid grid-cols-3 gap-4">
                  <fieldset className="fieldset">
                    <label className="fieldset-legend" htmlFor="shelter-length">
                      Length (ft)
                    </label>
                    <input
                      id="shelter-length"
                      type="number"
                      className="input input-bordered w-full"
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
                  </fieldset>
                  <fieldset className="fieldset">
                    <label className="fieldset-legend" htmlFor="shelter-width">
                      Width (ft)
                    </label>
                    <input
                      id="shelter-width"
                      type="number"
                      className="input input-bordered w-full"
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
                  </fieldset>
                  <fieldset className="fieldset">
                    <label className="fieldset-legend" htmlFor="shelter-height">
                      Height (ft)
                    </label>
                    <input
                      id="shelter-height"
                      type="number"
                      className="input input-bordered w-full"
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
                  </fieldset>
                </div>
              </>
            )}

            {["car", "truck", "van"].includes(shelter.shelter_type) && (
              <div className="space-y-2">
                <label className="label cursor-pointer justify-start gap-3">
                  <input
                    type="checkbox"
                    className="checkbox checkbox-primary"
                    checked={editForm.needs_power}
                    onChange={(e) => setEditForm((f) => ({ ...f, needs_power: e.target.checked }))}
                  />
                  <span className="label-text">Needs electrical power hookup</span>
                </label>
                <label className="label cursor-pointer justify-start gap-3">
                  <input
                    type="checkbox"
                    className="checkbox checkbox-primary"
                    checked={editForm.needs_pumping}
                    onChange={(e) => setEditForm((f) => ({ ...f, needs_pumping: e.target.checked }))}
                  />
                  <span className="label-text">Needs waste pumping</span>
                </label>
              </div>
            )}

            {shelter.shelter_type === "other" && (
              <fieldset className="fieldset">
                <label className="fieldset-legend" htmlFor="shelter-description">
                  Describe your shelter
                </label>
                <input
                  id="shelter-description"
                  type="text"
                  className="input input-bordered w-full"
                  placeholder="e.g., Geodesic dome, Yurt, Custom build..."
                  value={editForm.shelter_description}
                  onChange={(e) => setEditForm((f) => ({ ...f, shelter_description: e.target.value }))}
                />
              </fieldset>
            )}

            {error && <p className="text-error text-sm">{error}</p>}

            <div className="flex gap-2">
              <button type="button" className="btn btn-primary" onClick={handleUpdate} disabled={loading}>
                {loading ? "Saving..." : "Save Changes"}
              </button>
              <button type="button" className="btn btn-ghost" onClick={() => setIsEditing(false)} disabled={loading}>
                Cancel
              </button>
            </div>
          </div>
        ) : (
          // View mode
          <>
            <div className="flex items-center justify-between">
              <h2 className="card-title text-lg">{shelter.name || `${owner?.name}'s Shelter`}</h2>
              <div className="flex items-center gap-2">
                <span className="badge badge-outline">{shelterTypeLabels[shelter.shelter_type]}</span>
                {shelter.pod && <span className="badge badge-secondary">{shelter.pod.name}</span>}
                {isOwner && actions.update && (
                  <button type="button" className="btn btn-ghost btn-sm" onClick={() => setIsEditing(true)}>
                    <Pencil className="h-4 w-4" />
                  </button>
                )}
                {isOwner && actions.delete && !confirmingDelete && (
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm text-error"
                    onClick={() => setConfirmingDelete(true)}
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                )}
              </div>
            </div>
            <p className="text-base-content/60 text-sm">
              {(shelter.shelter_type === "rv" || shelter.shelter_type === "trailer") && (
                <>
                  {shelter.rv_length_ft}ft • {shelter.rv_amperage}A •{" "}
                </>
              )}
              {DIMENSIONED_SHELTER_TYPES.includes(shelter.shelter_type as (typeof DIMENSIONED_SHELTER_TYPES)[number]) &&
                shelter.shelter_length_ft && (
                  <>
                    {shelter.shelter_length_ft}×{shelter.shelter_width_ft}×{shelter.shelter_height_ft}ft •{" "}
                  </>
                )}
              {["car", "truck", "van"].includes(shelter.shelter_type) && (
                <>
                  {shelter.needs_power && "Power "}
                  {shelter.needs_pumping && "Pumping "}
                  {(shelter.needs_power || shelter.needs_pumping) && "• "}
                </>
              )}
              {shelter.shelter_type === "other" && shelter.shelter_description && <>{shelter.shelter_description} • </>}
              {shelter.members.length}/{shelter.max_occupants} occupants
            </p>

            <div className="space-y-3">
              <div>
                <p className="mb-1 font-medium text-sm">Occupants</p>
                <ul className="text-base-content/60 text-sm">
                  {shelter.members.map((member) => (
                    <li key={member.id} className="flex items-center gap-1">
                      {member.name} {member.is_owner && "(Owner)"}
                      {member.status === "invited" && <span className="badge badge-info badge-xs">Invited</span>}
                      {member.status === "pending" && <span className="badge badge-warning badge-xs">Pending</span>}
                    </li>
                  ))}
                </ul>
              </div>

              {error && <p className="text-error text-sm">{error}</p>}

              {/* Owner invite button */}
              {isOwner && actions.invite && !isFull && (
                <div className="space-y-2">
                  {!showInvite ? (
                    <button type="button" className="btn btn-outline btn-sm gap-1" onClick={() => setShowInvite(true)}>
                      <UserPlus className="h-3.5 w-3.5" />
                      Invite Member
                    </button>
                  ) : (
                    <div className="rounded-lg border border-base-300 p-3">
                      <div className="mb-2 flex items-center justify-between">
                        <p className="font-medium text-sm">Invite a Member</p>
                        <button type="button" className="btn btn-ghost btn-xs" onClick={() => setShowInvite(false)}>
                          <X className="h-3 w-3" />
                        </button>
                      </div>
                      <InviteMemberForm
                        shelterId={shelter.id}
                        existingMemberIds={shelter.members.map((m) => m.id)}
                        actions={actions.invite}
                      />
                    </div>
                  )}
                </div>
              )}

              {isOwner && confirmingDelete && (
                <div className="flex items-center gap-2 rounded-lg border border-error/30 bg-error/10 p-3">
                  <p className="flex-1 text-error text-sm">Delete this shelter? This cannot be undone.</p>
                  <button type="button" className="btn btn-error btn-sm" onClick={handleDelete} disabled={loading}>
                    {loading ? "Deleting..." : "Confirm Delete"}
                  </button>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={() => setConfirmingDelete(false)}
                    disabled={loading}
                  >
                    Cancel
                  </button>
                </div>
              )}

              {mode === "join" && !isMember && !isFull && (
                <button type="button" className="btn btn-primary btn-sm" onClick={handleJoin} disabled={loading}>
                  {loading ? "Joining..." : "Request to Join"}
                </button>
              )}

              {isMember && !isOwner && (
                <button type="button" className="btn btn-outline btn-sm" onClick={handleLeave} disabled={loading}>
                  {loading ? "Leaving..." : "Leave Shelter"}
                </button>
              )}

              {isFull && !isMember && <p className="text-base-content/60 text-sm">Shelter is full</p>}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
