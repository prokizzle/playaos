"use client";

import type { JSX } from "react";
import { Fragment, type RefObject } from "react";

import { getDietaryBadges } from "@playa-os/portal-data/shifts/utils";
import { Button } from "@playaos/ui-kit";
import { format, parseISO } from "date-fns";
import { AlertTriangle, Pencil, X } from "lucide-react";

import { ShiftRoleSelect } from "./shift-role-select";
import type { Shift, ShiftRoleOption, Signup } from "./types";

export interface ShiftSignupGroup {
  tagName: string | null;
  tagColor: string;
  signups: Signup[];
}

export interface ShiftEditForm {
  max_slots: number;
  notes: string;
  start_time: string;
  end_time: string;
}

/** Inline shift-editing state and its setters, as returned by `useShiftTableState`. */
export interface ShiftEditControls {
  editingShiftId: string | null;
  editForm: ShiftEditForm;
  isSavingEdit: boolean;
  onUpdateShift?: (shiftId: string, updates: Partial<ShiftEditForm>) => Promise<{ error?: string; success?: boolean }>;
  startEditingShift: (shift: Shift) => void;
  setEditingShiftId: (id: string | null) => void;
  setEditForm: (form: ShiftEditForm) => void;
  saveShiftEdit: (shiftId: string) => void;
}

/** Add-member picker state and its setters, as returned by `useShiftTableState`. */
export interface ShiftAddMemberControls {
  addingToShiftId: string | null;
  addMemberError: string | null;
  memberSearch: string;
  setMemberSearch: (v: string) => void;
  selectedMemberId: string;
  setSelectedMemberId: (id: string) => void;
  showMemberDropdown: boolean;
  setShowMemberDropdown: (v: boolean) => void;
  filteredMembers: { id: string; name: string; email?: string | null }[];
  isFetchingMembers: boolean;
  dropdownRef: RefObject<HTMLDivElement | null>;
  prepareAddMember: (shift: Shift) => void;
  handleAddMember: (shiftId: string) => void;
  setAddingToShiftId: (id: string | null) => void;
  setAddMemberError: (err: string | null) => void;
}

export interface ShiftExpandedPanelProps {
  shift: Shift;
  roleList: ShiftRoleOption[];
  expandedShiftGroups: ShiftSignupGroup[] | null;
  setExpandedShiftId: (id: string | null) => void;
  handleUpdateRole: (signupId: string, role: string) => void;
  handleRemoveSignup: (signupId: string) => void;
  edit: ShiftEditControls;
  addMember: ShiftAddMemberControls;
  /** An archived event: roles shown as text, no remove, edit or add-member controls. */
  readOnly?: boolean;
}

export function ShiftExpandedPanel({
  shift,
  roleList,
  expandedShiftGroups,
  setExpandedShiftId,
  handleUpdateRole,
  handleRemoveSignup,
  edit,
  addMember,
  readOnly = false,
}: ShiftExpandedPanelProps): JSX.Element {
  // Destructured here rather than threaded through the body: the two groups keep
  // the call site readable while every reference below stays on the flat names.
  const {
    editingShiftId,
    editForm,
    isSavingEdit,
    onUpdateShift,
    startEditingShift,
    setEditingShiftId,
    setEditForm,
    saveShiftEdit,
  } = edit;
  const {
    addingToShiftId,
    addMemberError,
    memberSearch,
    setMemberSearch,
    selectedMemberId,
    setSelectedMemberId,
    showMemberDropdown,
    setShowMemberDropdown,
    filteredMembers,
    isFetchingMembers,
    dropdownRef,
    prepareAddMember,
    handleAddMember,
    setAddingToShiftId,
    setAddMemberError,
  } = addMember;
  return (
    <div className="rounded-box border border-base-300 bg-base-100 p-4">
      <div className="mb-3 flex items-center justify-between">
        <h4 className="font-semibold">
          {shift.shift_type_name} — {format(parseISO(shift.shift_date), "EEEE, MMMM d")}
        </h4>
        <div className="flex gap-1">
          {!readOnly && onUpdateShift && editingShiftId !== shift.id && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="btn-square"
              onClick={() => startEditingShift(shift)}
              title="Edit shift"
            >
              <Pencil className="h-4 w-4" />
            </Button>
          )}
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="btn-square"
            onClick={() => setExpandedShiftId(null)}
          >
            <X className="h-4 w-4" />
          </Button>
        </div>
      </div>

      {editingShiftId === shift.id ? (
        <div className="mb-3 grid grid-cols-2 gap-3 rounded bg-base-200 p-3 sm:grid-cols-4">
          <label className="fieldset">
            <span className="fieldset-legend text-xs">Start</span>
            <input
              type="time"
              className="input input-bordered input-sm w-full"
              value={editForm.start_time}
              onChange={(e) => setEditForm({ ...editForm, start_time: e.target.value })}
            />
          </label>
          <label className="fieldset">
            <span className="fieldset-legend text-xs">End</span>
            <input
              type="time"
              className="input input-bordered input-sm w-full"
              value={editForm.end_time}
              onChange={(e) => setEditForm({ ...editForm, end_time: e.target.value })}
            />
          </label>
          <label className="fieldset">
            <span className="fieldset-legend text-xs">Max Slots</span>
            <input
              type="number"
              className="input input-bordered input-sm w-full"
              min={1}
              value={editForm.max_slots}
              onChange={(e) => setEditForm({ ...editForm, max_slots: parseInt(e.target.value, 10) || 1 })}
            />
          </label>
          <label className="fieldset col-span-2 sm:col-span-1">
            <span className="fieldset-legend text-xs">Notes</span>
            <input
              type="text"
              className="input input-bordered input-sm w-full"
              placeholder="Optional notes"
              value={editForm.notes}
              onChange={(e) => setEditForm({ ...editForm, notes: e.target.value })}
            />
          </label>
          <div className="col-span-2 flex gap-2 sm:col-span-4">
            <Button
              type="button"
              variant="primary"
              size="sm"
              disabled={isSavingEdit}
              onClick={() => saveShiftEdit(shift.id)}
            >
              {isSavingEdit ? "Saving..." : "Save"}
            </Button>
            <Button type="button" variant="ghost" size="sm" onClick={() => setEditingShiftId(null)}>
              Cancel
            </Button>
          </div>
        </div>
      ) : (
        shift.notes && <p className="mb-3 text-base-content/60 text-sm">{shift.notes}</p>
      )}

      {shift.signups.length === 0 ? (
        <div className="flex items-center gap-2 py-4 text-base-content/50">
          <AlertTriangle className="h-4 w-4 text-warning" />
          <span>No one assigned yet</span>
        </div>
      ) : (
        <table className="table-xs table w-full">
          <thead>
            <tr>
              <th>Member</th>
              <th>Role</th>
              <th>Status</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {(expandedShiftGroups || [{ tagName: null, tagColor: "neutral", signups: shift.signups }]).map(
              ({ tagName, tagColor, signups: groupSignups }) => (
                <Fragment key={tagName ?? "_untagged"}>
                  {tagName && (
                    <tr>
                      <td colSpan={4} className="pt-3 pb-1">
                        <span className={`badge badge-${tagColor} badge-sm`}>{tagName}</span>
                      </td>
                    </tr>
                  )}
                  {groupSignups.map((s) => (
                    <tr key={s.id}>
                      <td className="font-medium">
                        <div className="flex items-center gap-2">
                          <span>{s.member_name}</span>
                          {s.force_assigned && <span className="badge badge-warning badge-xs">forced</span>}
                          {getDietaryBadges(s.dietary_restrictions ?? null).map((badge) => (
                            <span key={badge.label} className="badge badge-ghost badge-xs" title={badge.label}>
                              {badge.emoji}
                            </span>
                          ))}
                        </div>
                      </td>
                      <td className="text-xs">
                        {readOnly ? (
                          <span>{roleList.find((r) => r.value === s.role)?.label ?? s.role}</span>
                        ) : (
                          <ShiftRoleSelect
                            currentRole={s.role}
                            onChange={(r) => handleUpdateRole(s.id, r)}
                            roles={roleList}
                          />
                        )}
                      </td>
                      <td>
                        <span className="badge badge-ghost badge-xs capitalize">{s.status}</span>
                      </td>
                      <td>
                        {!readOnly && (
                          <Button
                            type="button"
                            variant="ghost"
                            size="xs"
                            className="text-error"
                            onClick={() => handleRemoveSignup(s.id)}
                            title="Remove"
                          >
                            <X className="h-3 w-3" />
                          </Button>
                        )}
                      </td>
                    </tr>
                  ))}
                </Fragment>
              ),
            )}
          </tbody>
        </table>
      )}

      {readOnly ? null : addingToShiftId === shift.id ? (
        <div className="mt-2 rounded bg-base-200 p-2">
          {addMemberError && (
            <div className="alert alert-warning mb-2 py-2 text-sm">
              <AlertTriangle className="h-4 w-4" />
              <span>{addMemberError}</span>
            </div>
          )}
          <div className="flex items-center gap-2">
            <div className="relative flex-1" ref={dropdownRef}>
              <input
                type="text"
                className="input input-bordered input-sm w-full"
                placeholder={isFetchingMembers ? "Loading members..." : "Search by name or email..."}
                value={memberSearch}
                onChange={(e) => {
                  setMemberSearch(e.target.value);
                  setSelectedMemberId("");
                  setShowMemberDropdown(true);
                }}
                onFocus={() => setShowMemberDropdown(true)}
                disabled={isFetchingMembers}
              />
              {showMemberDropdown && filteredMembers.length > 0 && (
                <ul className="absolute z-20 mt-1 max-h-48 w-full overflow-y-auto rounded-box border border-base-300 bg-base-100 shadow-lg">
                  {filteredMembers.slice(0, 20).map((m) => (
                    <li key={m.id}>
                      <button
                        type="button"
                        className={`flex w-full flex-col px-3 py-2 text-left hover:bg-base-200 ${selectedMemberId === m.id ? "bg-primary/10" : ""}`}
                        onClick={() => {
                          setSelectedMemberId(m.id);
                          setMemberSearch(m.name);
                          setShowMemberDropdown(false);
                        }}
                      >
                        <span className="font-medium text-sm">{m.name}</span>
                        {m.email && <span className="text-base-content/50 text-xs">{m.email}</span>}
                      </button>
                    </li>
                  ))}
                  {filteredMembers.length > 20 && (
                    <li className="px-3 py-2 text-base-content/50 text-xs">
                      {filteredMembers.length - 20} more — type to narrow results
                    </li>
                  )}
                </ul>
              )}
              {showMemberDropdown && !isFetchingMembers && filteredMembers.length === 0 && memberSearch && (
                <div className="absolute z-20 mt-1 w-full rounded-box border border-base-300 bg-base-100 px-3 py-2 text-base-content/50 text-sm shadow-lg">
                  No members found
                </div>
              )}
            </div>
            <Button
              type="button"
              variant="primary"
              size="sm"
              disabled={!selectedMemberId}
              onClick={() => handleAddMember(shift.id)}
            >
              Add
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => {
                setAddingToShiftId(null);
                setAddMemberError(null);
              }}
            >
              Cancel
            </Button>
          </div>
        </div>
      ) : (
        <Button
          type="button"
          variant="ghost"
          size="xs"
          className="mt-2 gap-1 text-primary"
          onClick={() => prepareAddMember(shift)}
        >
          + Add Member
        </Button>
      )}

      <div className="mt-3 flex items-center gap-2 text-base-content/50 text-xs">
        {shift.is_published && <span className="badge badge-success badge-xs">Published</span>}
        <span>
          {shift.signups.length}/{shift.max_slots} slots filled
        </span>
      </div>
    </div>
  );
}
