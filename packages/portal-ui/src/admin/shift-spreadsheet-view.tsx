"use client";

import { useCallback, useState } from "react";

import type { ShiftRole } from "@playa-os/portal-data/shifts/assignment-role";
import type { RosterShelter, ShelterForShift } from "@playa-os/portal-data/shifts/roster-types";
import type { Result } from "@playa-os/portal-infra/errors/result";
import { Users, X } from "lucide-react";

import { BatchAssignModal } from "./batch-assign-modal";
import { ShiftRosterTab } from "./shift-roster-tab";
import { ShiftTableView } from "./shift-table-view";

interface Shift {
  id: string;
  shift_date: string;
  start_time: string;
  end_time: string;
  max_slots: number;
  shift_type_name: string;
  signups: {
    id: string;
    user_id?: string;
    member_name: string;
    status: string;
    role?: string;
    force_assigned?: boolean;
    dietary_restrictions?: string[] | null;
  }[];
  notes?: string;
  is_published?: boolean;
}

interface ImportantDate {
  date: string;
  title: string;
  category: string | null;
}

interface ShiftSpreadsheetViewProps {
  shifts: Shift[];
  eventStartDate?: string;
  eventEndDate?: string;
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  importantDates?: ImportantDate[];
  onRemoveSignup?: (signupId: string) => Promise<{ error?: string; success?: boolean }>;
  onAssignMember?: (
    shiftId: string,
    userId: string,
    options?: { forceAssign?: boolean },
  ) => Promise<Result<{ conflictType?: "availability"; error?: string } | undefined>>;
  onDeleteShift?: (shiftId: string) => Promise<{ error?: string; success?: boolean }>;
  onUpdateShift?: (
    shiftId: string,
    updates: { max_slots?: number; notes?: string; start_time?: string; end_time?: string },
  ) => Promise<{ error?: string; success?: boolean }>;
  onUpdateRole?: (signupId: string, role: ShiftRole) => Promise<{ error?: string; success?: boolean }>;
  fetchAvailableMembers?: (shiftDate: string) => Promise<{
    members?: Array<{
      id: string;
      name: string;
      email?: string | null;
      arrival_date: string | null;
      departure_date: string | null;
      dietary_restrictions?: string[] | null;
    }>;
    error?: string;
  }>;
  fetchAvailableShelters?: (shiftDate: string) => Promise<{ shelters?: ShelterForShift[]; error?: string }>;
  onAssignShelter?: (
    shiftId: string,
    shelterId: string,
    options?: { forceAssign?: boolean },
  ) => Promise<{
    error?: string;
    success?: boolean;
    conflictType?: string;
    assignedCount?: number;
    skippedCount?: number;
  }>;
  fetchRoster: () => Promise<{ roster?: RosterShelter[]; error?: string }>;
  memberTags?: Record<string, { name: string; color: string }[]>;
  currentUserId?: string;
  /** Configurable roles from shift_roles; used for dropdowns and labels. */
  shiftRoles?: { value: string; label: string; group: string; isLead?: boolean }[];
  /** An archived event: no mutation controls, and no optimistic edits (mutation callbacks are ignored). */
  readOnly?: boolean;
}

export function ShiftSpreadsheetView({
  shifts,
  onRemoveSignup,
  onAssignMember,
  onDeleteShift,
  onUpdateShift,
  onUpdateRole,
  fetchAvailableMembers,
  fetchRoster,
  memberTags,
  currentUserId,
  shiftRoles,
  readOnly = false,
}: ShiftSpreadsheetViewProps) {
  const [rosterOpen, setRosterOpen] = useState(false);
  const [batchMemberIds, setBatchMemberIds] = useState<string[]>([]);
  const [localShifts, setLocalShifts] = useState(shifts);

  const removeSignup = useCallback((signupId: string) => {
    setLocalShifts((prev) =>
      prev.map((shift) => {
        const filtered = shift.signups.filter((s) => s.id !== signupId);
        if (filtered.length === shift.signups.length) return shift;
        return { ...shift, signups: filtered };
      }),
    );
  }, []);

  const removeShift = useCallback((shiftId: string) => {
    setLocalShifts((prev) => prev.filter((s) => s.id !== shiftId));
  }, []);

  function handleAssignSelected(memberIds: string[]) {
    setBatchMemberIds(memberIds);
  }

  function handleBatchClose() {
    setBatchMemberIds([]);
  }

  function handleBatchComplete() {
    setBatchMemberIds([]);
    setRosterOpen(false); // Close roster after batch assignment
  }

  return (
    <div className="flex h-[calc(100vh-200px)] gap-6">
      {/* Main Table View */}
      <div className="flex flex-1 flex-col overflow-hidden">
        <div className="mb-4 flex items-center justify-between">
          <div className="text-base-content/60 text-sm">{/* Left side header content if needed */}</div>
          <button
            type="button"
            className={`btn btn-sm gap-2 ${rosterOpen ? "btn-active" : "btn-outline"}`}
            onClick={() => setRosterOpen(!rosterOpen)}
          >
            <Users className="h-4 w-4" />
            {rosterOpen ? "Hide Roster" : "Show Roster"}
          </button>
        </div>

        <div className="flex-1 overflow-y-auto pr-2">
          {readOnly ? (
            <ShiftTableView shifts={localShifts} readOnly shiftRoles={shiftRoles} memberTags={memberTags} />
          ) : (
            <ShiftTableView
              shifts={localShifts}
              onRemoveSignup={onRemoveSignup}
              onDeleteShift={onDeleteShift}
              onUpdateShift={onUpdateShift}
              onOptimisticRemoveSignup={removeSignup}
              onOptimisticRemoveShift={removeShift}
              onAssignMember={onAssignMember}
              onUpdateRole={
                onUpdateRole as (signupId: string, role: string) => Promise<{ error?: string; success?: boolean }>
              }
              fetchAvailableMembers={fetchAvailableMembers}
              shiftRoles={shiftRoles}
              memberTags={memberTags}
              currentUserId={currentUserId}
            />
          )}
        </div>
      </div>

      {/* Roster Sidebar (Drawer/Panel) */}
      {rosterOpen && (
        <div className="w-80 flex-shrink-0 overflow-y-auto border-base-300 border-l pl-6">
          <div className="mb-4 flex items-center justify-between">
            <h3 className="font-semibold">Member Roster</h3>
            <button type="button" className="btn btn-ghost btn-xs btn-square" onClick={() => setRosterOpen(false)}>
              <X className="h-4 w-4" />
            </button>
          </div>
          <ShiftRosterTab fetchRoster={fetchRoster} onAssignSelected={readOnly ? undefined : handleAssignSelected} />
        </div>
      )}

      {/* Batch assign modal */}
      {onAssignMember && !readOnly && (
        <BatchAssignModal
          memberIds={batchMemberIds}
          shifts={localShifts}
          onAssign={onAssignMember}
          onClose={handleBatchClose}
          onComplete={handleBatchComplete}
        />
      )}
    </div>
  );
}
