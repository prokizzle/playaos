"use client";

import { Button } from "@playaos/ui-kit";
import { format, parseISO } from "date-fns";
import { ArrowDown, ArrowUp, ArrowUpDown, ChevronDown, LayoutGrid, List, Trash2 } from "lucide-react";

import { AssignedSummary } from "./shift-table-view/assigned-summary";
import { DayGroupedView } from "./shift-table-view/day-grouped-view";
import { ShiftExpandedPanel } from "./shift-table-view/shift-expanded-panel";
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
  readOnly = false,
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
        <DayGroupedView
          shifts={filtered}
          onDeleteShift={readOnly ? undefined : handleDeleteShift}
          roleLabels={roleList}
        />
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
                          {!readOnly && (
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
                          )}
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

          {expandedShiftId &&
            (() => {
              const shift = sorted.find((s) => s.id === expandedShiftId);
              if (!shift) return null;
              return (
                <ShiftExpandedPanel
                  shift={shift}
                  roleList={roleList}
                  expandedShiftGroups={expandedShiftGroups}
                  setExpandedShiftId={setExpandedShiftId}
                  handleUpdateRole={handleUpdateRole}
                  handleRemoveSignup={handleRemoveSignup}
                  readOnly={readOnly}
                  edit={{
                    editingShiftId,
                    editForm,
                    isSavingEdit,
                    onUpdateShift,
                    startEditingShift,
                    setEditingShiftId,
                    setEditForm,
                    saveShiftEdit,
                  }}
                  addMember={{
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
                  }}
                />
              );
            })()}
        </>
      )}
    </div>
  );
}
