"use client";

import { useEffect, useMemo, useState } from "react";

import type { ShiftRole } from "@playa-os/portal-data/shifts/assignment-role";
import type { RosterShelter } from "@playa-os/portal-data/shifts/roster-types";
import type { Result } from "@playa-os/portal-infra/errors/result";
import { format, parseISO } from "date-fns";

import { AssignMemberModal } from "./assign-member-modal";
import { resolveShiftFocusTarget } from "./shift-focus-deep-link";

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

interface ShiftDayPlannerViewProps {
  shifts: Shift[];
  fetchRoster: () => Promise<{ roster?: RosterShelter[]; error?: string }>;
  onRemoveSignup: (signupId: string) => Promise<{ error?: string; success?: boolean }>;
  onAssignMember: (
    shiftId: string,
    userId: string,
    options?: { forceAssign?: boolean },
  ) => Promise<Result<{ conflictType?: "availability"; error?: string } | undefined>>;
  onDeleteShift: (shiftId: string) => Promise<{ error?: string; success?: boolean }>;
  onUpdateShift: (
    shiftId: string,
    updates: { max_slots?: number; notes?: string; start_time?: string; end_time?: string },
  ) => Promise<{ error?: string; success?: boolean }>;
  onUpdateRole: (signupId: string, role: ShiftRole) => Promise<{ error?: string; success?: boolean }>;
  fetchAvailableMembers: (shiftDate: string) => Promise<{
    members?: Array<{
      id: string;
      name: string;
      arrival_date: string | null;
      departure_date: string | null;
    }>;
    error?: string;
  }>;
  memberTags?: Record<string, { name: string; color: string }[]>;
  currentUserId?: string;
  /** Configurable roles from shift_roles; for future use in assign modal. */
  shiftRoles?: { value: string; label: string; group: string; isLead?: boolean }[];
  /** Share-link deep link: scroll/highlight this shift (`?focus=` from /s/{hash}). */
  focusShiftId?: string;
}

export function ShiftDayPlannerView({
  shifts,
  fetchRoster,
  onRemoveSignup,
  onAssignMember,
  onDeleteShift: _onDeleteShift,
  onUpdateShift: _onUpdateShift,
  onUpdateRole: _onUpdateRole,
  fetchAvailableMembers,
  memberTags = {},
  currentUserId,
  shiftRoles: _shiftRoles,
  focusShiftId,
}: ShiftDayPlannerViewProps) {
  const [selectedShift, setSelectedShift] = useState<{ id: string; date: string; type: string } | null>(null);
  const [highlightedShiftId, setHighlightedShiftId] = useState<string | null>(null);

  useEffect(() => {
    const match = resolveShiftFocusTarget(focusShiftId, shifts);
    if (!match) return;
    setHighlightedShiftId(match.id);
    // Open assign modal so the deep-link lands on an actionable shift surface.
    setSelectedShift({ id: match.id, date: match.shift_date, type: match.shift_type_name });
    requestAnimationFrame(() => {
      document.getElementById(`shift-row-${match.id}`)?.scrollIntoView({ behavior: "smooth", block: "center" });
    });
  }, [focusShiftId, shifts]);

  // Group shifts by date
  const shiftsByDate = useMemo(() => {
    const grouped: Record<string, Shift[]> = {};
    for (const shift of shifts) {
      if (!grouped[shift.shift_date]) grouped[shift.shift_date] = [];
      grouped[shift.shift_date].push(shift);
    }
    // Sort shifts within each day by start time
    for (const date of Object.keys(grouped)) {
      grouped[date].sort((a, b) => a.start_time.localeCompare(b.start_time));
    }
    return grouped;
  }, [shifts]);

  const sortedDates = useMemo(() => Object.keys(shiftsByDate).sort((a, b) => a.localeCompare(b)), [shiftsByDate]);

  // Fetch roster for unassigned members
  const [roster, setRoster] = useState<RosterShelter[]>([]);
  const [rosterLoading, setRosterLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    fetchRoster().then((result) => {
      if (cancelled) return;
      if (result.roster) setRoster(result.roster);
      setRosterLoading(false);
    });
    return () => {
      cancelled = true;
    };
  }, [fetchRoster]);

  // Get members who need shifts (not complete)
  const membersNeedingShifts = useMemo(() => {
    const result: { shelterName: string | null; members: { id: string; name: string; quotaStatus: string }[] }[] = [];

    for (const shelter of roster) {
      const membersNeeding = shelter.members.filter((m) => m.quota.status !== "complete");
      if (membersNeeding.length > 0) {
        result.push({
          shelterName: shelter.shelterName,
          members: membersNeeding.map((m) => ({
            id: m.id,
            name: m.name,
            quotaStatus: m.quota.status,
          })),
        });
      }
    }

    // Sort: named shelters first, then null (unassigned)
    return result.sort((a, b) => {
      if (a.shelterName === null && b.shelterName !== null) return 1;
      if (a.shelterName !== null && b.shelterName === null) return -1;
      return (a.shelterName || "").localeCompare(b.shelterName || "");
    });
  }, [roster]);

  function handleAssignClick(shift: Shift) {
    setSelectedShift({ id: shift.id, date: shift.shift_date, type: shift.shift_type_name });
  }

  async function _handleAssign(userId: string, forceAssign = false) {
    if (!selectedShift) return { error: "Missing data" };
    return onAssignMember(selectedShift.id, userId, { forceAssign });
  }

  return (
    <div className="space-y-6">
      {/* Top Section: Members who need shifts, grouped by shelter */}
      <div className="rounded-lg border border-base-300 bg-base-100 p-4">
        <h2 className="mb-3 font-semibold">Members Needing Shifts</h2>
        <div className="flex gap-4 overflow-x-auto pb-2">
          {rosterLoading ? (
            <span className="loading loading-spinner loading-sm" />
          ) : membersNeedingShifts.length === 0 ? (
            <p className="text-base-content/60 text-sm">All members have complete shift quotas!</p>
          ) : (
            membersNeedingShifts.map((shelter) => (
              <div key={shelter.shelterName ?? "unassigned"} className="min-w-[180px] shrink-0 rounded bg-base-200 p-3">
                <h3 className="mb-2 font-medium text-sm">
                  {shelter.shelterName ?? "Unassigned"}
                  <span className="ml-1 text-base-content/60">({shelter.members.length})</span>
                </h3>
                <ul className="space-y-1">
                  {shelter.members.map((m) => (
                    <li
                      key={m.id}
                      className={`text-xs ${
                        m.quotaStatus === "none" ? "text-error" : m.quotaStatus === "incomplete" ? "text-warning" : ""
                      }`}
                    >
                      {m.name}
                    </li>
                  ))}
                </ul>
              </div>
            ))
          )}
        </div>
      </div>

      {/* Main Content: Day Sections */}
      {sortedDates.length === 0 ? (
        <p className="text-base-content/60">No shifts scheduled.</p>
      ) : (
        sortedDates.map((date) => (
          <DaySection
            key={date}
            date={date}
            shifts={shiftsByDate[date]}
            memberTags={memberTags}
            onRemoveSignup={onRemoveSignup}
            onAssignMember={handleAssignClick}
            currentUserId={currentUserId}
            highlightedShiftId={highlightedShiftId}
          />
        ))
      )}

      {/* Assign Member Modal */}
      {selectedShift && (
        <AssignMemberModal
          shiftId={selectedShift.id}
          shiftDate={selectedShift.date}
          shiftTypeName={selectedShift.type}
          onClose={() => setSelectedShift(null)}
          onAssign={onAssignMember}
          fetchAvailableMembers={fetchAvailableMembers}
        />
      )}
    </div>
  );
}

function DaySection({
  date,
  shifts,
  memberTags,
  onRemoveSignup,
  onAssignMember,
  currentUserId,
  highlightedShiftId,
}: {
  date: string;
  shifts: Shift[];
  memberTags: Record<string, { name: string; color: string }[]>;
  onRemoveSignup: (signupId: string) => Promise<{ error?: string; success?: boolean }>;
  onAssignMember: (shift: Shift) => void;
  currentUserId?: string;
  highlightedShiftId?: string | null;
}) {
  const formattedDate = format(parseISO(date), "EEEE, MMMM d");

  // Group shifts by type
  const shiftsByType = useMemo(() => {
    const grouped: Record<string, Shift[]> = {};
    for (const shift of shifts) {
      const type = shift.shift_type_name;
      if (!grouped[type]) grouped[type] = [];
      grouped[type].push(shift);
    }
    return grouped;
  }, [shifts]);

  const shiftTypes = Object.keys(shiftsByType).sort();

  return (
    <section className="rounded-lg border border-base-300 bg-base-100 p-4">
      <h2 className="mb-4 font-bold text-xl">{formattedDate}</h2>

      {shiftTypes.map((type) => (
        <div key={type} className="mb-6 last:mb-0">
          <h3 className="mb-3 font-medium text-base-content/80">{type}</h3>

          <div className="space-y-3">
            {shiftsByType[type].map((shift) => (
              <ShiftRow
                key={shift.id}
                shift={shift}
                memberTags={memberTags}
                onRemoveSignup={onRemoveSignup}
                onAssignClick={() => onAssignMember(shift)}
                currentUserId={currentUserId}
                highlighted={highlightedShiftId === shift.id}
              />
            ))}
          </div>
        </div>
      ))}
    </section>
  );
}

function ShiftRow({
  shift,
  memberTags,
  onRemoveSignup,
  onAssignClick,
  currentUserId: _currentUserId,
  highlighted = false,
}: {
  shift: Shift;
  memberTags: Record<string, { name: string; color: string }[]>;
  onRemoveSignup: (signupId: string) => Promise<{ error?: string; success?: boolean }>;
  onAssignClick: () => void;
  currentUserId?: string;
  highlighted?: boolean;
}) {
  const [isExpanded, setIsExpanded] = useState(highlighted);
  useEffect(() => {
    if (highlighted) setIsExpanded(true);
  }, [highlighted]);

  const timeDisplay = `${shift.start_time.slice(0, 5)} - ${shift.end_time.slice(0, 5)}`;
  const filledSlots = shift.signups.filter((s) => s.status === "confirmed").length;
  const isFull = filledSlots >= shift.max_slots;

  return (
    <div
      id={`shift-row-${shift.id}`}
      data-shift-id={shift.id}
      className={`rounded border bg-base-50 ${highlighted ? "border-primary ring-2 ring-primary/40" : "border-base-200"}`}
    >
      {/* Shift Header */}
      <div className="flex w-full items-center justify-between">
        <button
          type="button"
          className="flex flex-1 cursor-pointer items-center justify-start gap-3 p-3 text-left hover:bg-base-100"
          onClick={() => setIsExpanded(!isExpanded)}
        >
          <span className="font-mono text-sm">{timeDisplay}</span>
          <span className="text-base-content/60 text-sm">
            {filledSlots}/{shift.max_slots} filled
          </span>
          {isFull && <span className="badge badge-success badge-sm">Full</span>}
        </button>
        <button type="button" className="btn btn-outline btn-sm mr-3" onClick={() => onAssignClick()}>
          + Add
        </button>
      </div>

      {/* Expanded: Show assigned members */}
      {isExpanded && (
        <div className="border-base-200 border-t bg-base-100 p-3">
          {shift.signups.length === 0 ? (
            <p className="text-base-content/60 text-sm">No one assigned yet</p>
          ) : (
            <ul className="space-y-1">
              {shift.signups.map((signup) => {
                const tags = memberTags[signup.user_id || ""] || [];
                return (
                  <li key={signup.id} className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <span className="text-sm">{signup.member_name}</span>
                      {tags.map((tag) => (
                        <span
                          key={tag.name}
                          className="badge badge-sm"
                          style={{ backgroundColor: tag.color, color: "white" }}
                        >
                          {tag.name}
                        </span>
                      ))}
                      {signup.force_assigned && <span className="badge badge-warning badge-xs">Forced</span>}
                    </div>
                    <button
                      type="button"
                      className="btn btn-ghost btn-xs text-error"
                      onClick={() => onRemoveSignup(signup.id)}
                    >
                      Remove
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
