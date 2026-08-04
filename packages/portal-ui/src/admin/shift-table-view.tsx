"use client";

import { Fragment } from "react";

import { getDietaryBadges } from "@playa-os/portal-data/shifts/utils";
import { Button } from "@playaos/ui-kit";
import { format, parseISO } from "date-fns";
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  ChevronDown,
  LayoutGrid,
  List,
  Pencil,
  Trash2,
  X,
} from "lucide-react";

import { AssignedSummary } from "./shift-table-view/assigned-summary";
import { DayGroupedView } from "./shift-table-view/day-grouped-view";
import { ShiftRoleSelect } from "./shift-table-view/shift-role-select";
import { StatusBadge } from "./shift-table-view/status-badge";
import type { ShiftTableViewProps, SortField } from "./shift-table-view/types";
import { useShiftTableState } from "./shift-table-view/use-shift-table-state";

export function ShiftTableView({
  shifts,
  onRemoveSignup,
  onDeleteShift,
  onUpdateShift,
  onOptimisticRemoveSignup,
  onOptimisticRemoveShift,
  onAssignMember,
  onUpdateRole,
  fetchAvailableMembers,
  memberTags,
  // biome-ignore lint/correctness/noUnusedFunctionParameters: reserved for future per-row "is me" highlighting
  currentUserId,
  shiftRoles,
}: ShiftTableViewProps) {
  const {
    roleList,
    viewMode,
    setViewMode,
    sortField,
    sortDir,
    filterType,
    setFilterType,
    filterStatus,
    setFilterStatus,
    expandedShiftId,
    setExpandedShiftId,
    addingToShiftId,
    setAddingToShiftId,
    isFetchingMembers,
    selectedMemberId,
    setSelectedMemberId,
    memberSearch,
    setMemberSearch,
    showMemberDropdown,
    setShowMemberDropdown,
    editingShiftId,
    setEditingShiftId,
    editForm,
    setEditForm,
    isSavingEdit,
    addMemberError,
    setAddMemberError,
    filteredMembers,
    expandedShiftGroups,
    dropdownRef,
    shiftTypes,
    filtered,
    sorted,
    toggleSort,
    handleRemoveSignup,
    handleDeleteShift,
    handleUpdateRole,
    startEditingShift,
    saveShiftEdit,
    prepareAddMember,
    handleAddMember,
    totalShifts,
    emptyShifts,
    fullShifts,
  } = useShiftTableState({
    shifts,
    onRemoveSignup,
    onDeleteShift,
    onUpdateShift,
    onOptimisticRemoveSignup,
    onOptimisticRemoveShift,
    onAssignMember,
    onUpdateRole,
    fetchAvailableMembers,
    memberTags,
    shiftRoles,
  });

  function SortIcon({ field }: { field: SortField }) {
    if (sortField !== field) return <ArrowUpDown className="h-3 w-3 opacity-30" />;
    return sortDir === "asc" ? <ArrowUp className="h-3 w-3" /> : <ArrowDown className="h-3 w-3" />;
  }

  return (
    <div className="space-y-4">
      {/* Filters & stats bar */}
      <div className="flex flex-wrap items-center gap-3">
        <select
          className="select select-bordered select-sm"
          value={filterType}
          onChange={(e) => setFilterType(e.target.value)}
        >
          <option value="all">All Types</option>
          {shiftTypes.map((t) => (
            <option key={t} value={t}>
              {t}
            </option>
          ))}
        </select>

        <select
          className="select select-bordered select-sm"
          value={filterStatus}
          onChange={(e) => setFilterStatus(e.target.value)}
        >
          <option value="all">All Statuses</option>
          <option value="empty">Empty</option>
          <option value="partial">Partial</option>
          <option value="full">Full</option>
        </select>

        <div className="ml-auto flex items-center gap-3">
          <div className="join">
            <Button
              type="button"
              size="xs"
              className={`join-item ${viewMode === "table" ? "btn-active" : ""}`}
              onClick={() => setViewMode("table")}
              title="Table view"
            >
              <List className="h-3 w-3" />
            </Button>
            <Button
              type="button"
              size="xs"
              className={`join-item ${viewMode === "grouped" ? "btn-active" : ""}`}
              onClick={() => setViewMode("grouped")}
              title="Grouped by day"
            >
              <LayoutGrid className="h-3 w-3" />
            </Button>
          </div>
          <div className="flex gap-2 text-base-content/60 text-xs">
            <span>{totalShifts} shifts</span>
            <span className="text-base-content/30">|</span>
            {emptyShifts > 0 && <span className="text-error">{emptyShifts} empty</span>}
            <span className="text-success">{fullShifts} full</span>
          </div>
        </div>
      </div>

      {viewMode === "grouped" ? (
        <DayGroupedView shifts={filtered} onDeleteShift={handleDeleteShift} roleLabels={roleList} />
      ) : (
        <>
          {/* Table */}
          <div className="overflow-x-auto">
            <table className="table-sm table w-full">
              <thead>
                <tr>
                  <th>
                    <button type="button" className="flex items-center gap-1" onClick={() => toggleSort("date")}>
                      Date <SortIcon field="date" />
                    </button>
                  </th>
                  <th>
                    <button type="button" className="flex items-center gap-1" onClick={() => toggleSort("time")}>
                      Time <SortIcon field="time" />
                    </button>
                  </th>
                  <th>
                    <button type="button" className="flex items-center gap-1" onClick={() => toggleSort("type")}>
                      Type <SortIcon field="type" />
                    </button>
                  </th>
                  <th>Assigned</th>
                  <th>
                    <button type="button" className="flex items-center gap-1" onClick={() => toggleSort("filled")}>
                      Slots <SortIcon field="filled" />
                    </button>
                  </th>
                  <th>
                    <button type="button" className="flex items-center gap-1" onClick={() => toggleSort("status")}>
                      Status <SortIcon field="status" />
                    </button>
                  </th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {sorted.map((shift) => {
                  const isExpanded = expandedShiftId === shift.id;
                  const isEmpty = shift.signups.length === 0;
                  const rowBg = isEmpty ? "bg-error/5" : "";

                  return (
                    <tr
                      key={shift.id}
                      className={`${rowBg} cursor-pointer hover:bg-base-200/50`}
                      onClick={() => setExpandedShiftId(isExpanded ? null : shift.id)}
                    >
                      <td className="whitespace-nowrap font-medium">
                        <div>{format(parseISO(shift.shift_date), "EEE, MMM d")}</div>
                      </td>
                      <td className="whitespace-nowrap font-mono text-xs">
                        {shift.start_time.slice(0, 5)}–{shift.end_time.slice(0, 5)}
                      </td>
                      <td>{shift.shift_type_name}</td>
                      <td>
                        {shift.signups.length === 0 ? (
                          <span className="text-base-content/30 text-xs">—</span>
                        ) : shift.signups.length <= 5 ? (
                          <div className="flex flex-wrap gap-1">
                            {shift.signups.slice(0, 3).map((s) => (
                              <span key={s.id} className="badge badge-ghost badge-xs">
                                {s.member_name.split(" ")[0]}
                              </span>
                            ))}
                            {shift.signups.length > 3 && (
                              <span className="badge badge-ghost badge-xs">+{shift.signups.length - 3}</span>
                            )}
                          </div>
                        ) : (
                          <AssignedSummary signups={shift.signups} roleLabels={roleList} />
                        )}
                      </td>
                      <td className="font-mono text-xs">
                        {shift.signups.length}/{shift.max_slots}
                      </td>
                      <td>
                        <StatusBadge count={shift.signups.length} max={shift.max_slots} />
                      </td>
                      <td>
                        <div className="flex gap-1">
                          <Button
                            type="button"
                            variant="ghost"
                            size="xs"
                            className="text-error"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleDeleteShift(shift.id);
                            }}
                            title="Delete shift"
                          >
                            <Trash2 className="h-3 w-3" />
                          </Button>
                          <ChevronDown className={`h-4 w-4 transition-transform ${isExpanded ? "rotate-180" : ""}`} />
                        </div>
                      </td>
                    </tr>
                  );
                })}
                {sorted.length === 0 && (
                  <tr>
                    <td colSpan={8} className="py-8 text-center text-base-content/60">
                      No shifts match the current filters.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          {/* Expanded detail panel (rendered outside the table for better layout) */}
          {expandedShiftId &&
            (() => {
              const shift = sorted.find((s) => s.id === expandedShiftId);
              if (!shift) return null;
              return (
                <div className="rounded-box border border-base-300 bg-base-100 p-4">
                  <div className="mb-3 flex items-center justify-between">
                    <h4 className="font-semibold">
                      {shift.shift_type_name} — {format(parseISO(shift.shift_date), "EEEE, MMMM d")}
                    </h4>
                    <div className="flex gap-1">
                      {onUpdateShift && editingShiftId !== shift.id && (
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
                                        <span
                                          key={badge.label}
                                          className="badge badge-ghost badge-xs"
                                          title={badge.label}
                                        >
                                          {badge.emoji}
                                        </span>
                                      ))}
                                    </div>
                                  </td>
                                  <td className="text-xs">
                                    <ShiftRoleSelect
                                      currentRole={s.role}
                                      onChange={(r) => handleUpdateRole(s.id, r)}
                                      roles={roleList}
                                    />
                                  </td>
                                  <td>
                                    <span className="badge badge-ghost badge-xs capitalize">{s.status}</span>
                                  </td>
                                  <td>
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
                                  </td>
                                </tr>
                              ))}
                            </Fragment>
                          ),
                        )}
                      </tbody>
                    </table>
                  )}

                  {/* Add Member Row */}
                  {addingToShiftId === shift.id ? (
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
            })()}
        </>
      )}
    </div>
  );
}
