"use client";

import { Fragment, useEffect, useMemo, useRef, useState } from "react";

import { getDietaryBadges, getShiftCoverageStatus } from "@playa-os/portal-data/shifts/utils";
import type { Result } from "@playa-os/portal-infra/errors/result";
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

import { getShiftRoleGroups } from "./shift-role-groups";

interface Signup {
  id: string;
  user_id?: string;
  member_name: string;
  status: string;
  role?: string;
  force_assigned?: boolean;
  dietary_restrictions?: string[] | null;
}

interface MemberTag {
  name: string;
  color: string;
}

interface Shift {
  id: string;
  shift_date: string;
  start_time: string;
  end_time: string;
  max_slots: number;
  shift_type_name: string;
  signups: Signup[];
  notes?: string;
  is_published?: boolean;
}

type SortField = "date" | "time" | "type" | "filled" | "status";
type SortDirection = "asc" | "desc";

interface ShiftTableViewProps {
  shifts: Shift[];
  onRemoveSignup?: (signupId: string) => Promise<{ error?: string; success?: boolean }>;
  onDeleteShift?: (shiftId: string) => Promise<{ error?: string; success?: boolean }>;
  onUpdateShift?: (
    shiftId: string,
    updates: { max_slots?: number; notes?: string; start_time?: string; end_time?: string },
  ) => Promise<{ error?: string; success?: boolean }>;
  onOptimisticRemoveSignup?: (signupId: string) => void;
  onOptimisticRemoveShift?: (shiftId: string) => void;
  onAssignMember?: (
    shiftId: string,
    userId: string,
    options?: { forceAssign?: boolean },
  ) => Promise<Result<{ conflictType?: "availability"; error?: string } | undefined>>;
  onUpdateRole?: (signupId: string, role: string) => Promise<{ error?: string; success?: boolean }>;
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
  memberTags?: Record<string, MemberTag[]>;
  currentUserId?: string;
  /** Configurable roles from shift_roles table; when provided, used for dropdown and labels. */
  shiftRoles?: { value: string; label: string; group: string; isLead?: boolean }[];
}

function StatusBadge({ count, max }: { count: number; max: number }) {
  const { status } = getShiftCoverageStatus(count, max);
  const styles = {
    understaffed: count === 0 ? "badge-error" : "badge-warning",
    full: "badge-success",
    overstaffed: "badge-info",
  };
  const labels = {
    understaffed: count === 0 ? "Empty" : "Partial",
    full: "Full",
    overstaffed: "Over",
  };
  return <span className={`badge badge-sm ${styles[status]}`}>{labels[status]}</span>;
}

const SHIFT_ROLES = [
  { value: "volunteer", label: "Volunteer", group: "Service" },
  { value: "lead", label: "Lead", group: "Service" },
  { value: "grill_master", label: "Grill Master", group: "Service" },
  { value: "batter_maker", label: "Batter Maker", group: "Service" },
  { value: "fluffer", label: "Fluffer", group: "Service" },
  { value: "water", label: "Water", group: "Camp" },
  { value: "pump_trucks", label: "Pump Trucks", group: "Camp" },
  { value: "placement", label: "Placement", group: "Camp" },
  { value: "power_hookup", label: "Power Hookup", group: "Camp" },
  { value: "burn_barrel", label: "Burn Barrel", group: "Camp" },
  { value: "compost_recycling", label: "Compost/Recycling", group: "Camp" },
];

function ShiftRoleSelect({
  currentRole,
  onChange,
  roles = SHIFT_ROLES,
}: {
  currentRole?: string;
  onChange: (role: string) => void;
  roles?: { value: string; label: string; group: string }[];
}) {
  const { serviceRoles, campRoles } = getShiftRoleGroups(roles);
  return (
    <select
      className="select select-ghost select-xs w-full max-w-[140px]"
      value={currentRole || "volunteer"}
      onChange={(e) => onChange(e.target.value)}
      onClick={(e) => e.stopPropagation()}
    >
      <optgroup label="Service Shifts">
        {serviceRoles.map((r) => (
          <option key={r.value} value={r.value}>
            {r.label}
          </option>
        ))}
      </optgroup>
      <optgroup label="Camp Shifts">
        {campRoles.map((r) => (
          <option key={r.value} value={r.value}>
            {r.label}
          </option>
        ))}
      </optgroup>
    </select>
  );
}

function AssignedSummary({
  signups,
  roleLabels = SHIFT_ROLES,
}: {
  signups: Signup[];
  roleLabels?: { value: string; label: string; group: string; isLead?: boolean }[];
}) {
  const roleList = roleLabels as { value: string; isLead?: boolean }[];
  const leadSlugs = roleList.some((r) => r.isLead) ? roleList.filter((r) => r.isLead).map((r) => r.value) : ["lead"];
  const lead = signups.find((s) => leadSlugs.includes(s.role || ""));
  const roleCounts = new Map<string, number>();
  for (const s of signups) {
    const role = s.role || "volunteer";
    roleCounts.set(role, (roleCounts.get(role) || 0) + 1);
  }
  // Show lead name (if any) + total count + top 2 non-volunteer roles
  const nonVolunteerRoles = [...roleCounts.entries()]
    .filter(([r]) => r !== "volunteer")
    .sort((a, b) => b[1] - a[1])
    .slice(0, 2);

  return (
    <div className="flex flex-col gap-0.5">
      <span className="text-xs">
        <span className="font-medium">{signups.length} assigned</span>
        {lead && <span className="text-base-content/60"> — Lead: {lead.member_name.split(" ")[0]}</span>}
      </span>
      {nonVolunteerRoles.length > 0 && (
        <div className="flex flex-wrap gap-1">
          {nonVolunteerRoles.map(([role, count]) => {
            const label = roleLabels.find((r) => r.value === role)?.label || role;
            return (
              <span key={role} className="badge badge-outline badge-xs">
                {count} {label}
              </span>
            );
          })}
        </div>
      )}
    </div>
  );
}

function DayGroupedView({
  shifts,
  onDeleteShift,
  roleLabels = SHIFT_ROLES,
}: {
  shifts: Shift[];
  onDeleteShift?: (shiftId: string) => void;
  roleLabels?: { value: string; label: string; group: string; isLead?: boolean }[];
}) {
  // Group by date, then by shift type within each date
  const grouped = useMemo(() => {
    const byDate = new Map<string, Shift[]>();
    for (const s of shifts) {
      const list = byDate.get(s.shift_date) || [];
      list.push(s);
      byDate.set(s.shift_date, list);
    }
    // Sort dates ascending
    const sortedDates = [...byDate.keys()].sort();
    return sortedDates.map((date) => {
      const dayShifts = byDate.get(date) || [];
      // Group by shift type
      const byType = new Map<string, Shift[]>();
      for (const s of dayShifts) {
        const list = byType.get(s.shift_type_name) || [];
        list.push(s);
        byType.set(s.shift_type_name, list);
      }
      // Sort types alphabetically
      const sortedTypes = [...byType.keys()].sort();
      return {
        date,
        types: sortedTypes.map((typeName) => ({
          name: typeName,
          shifts: (byType.get(typeName) || []).sort((a, b) => a.start_time.localeCompare(b.start_time)),
        })),
        totalSlots: dayShifts.reduce((sum, s) => sum + s.max_slots, 0),
        totalFilled: dayShifts.reduce((sum, s) => sum + s.signups.length, 0),
      };
    });
  }, [shifts]);

  if (grouped.length === 0) {
    return <p className="py-8 text-center text-base-content/60">No shifts match the current filters.</p>;
  }

  return (
    <div className="space-y-6">
      {grouped.map((day) => (
        <div key={day.date} className="rounded-box border border-base-300">
          {/* Day header */}
          <div className="flex items-center justify-between border-base-300 border-b bg-base-200 px-4 py-3">
            <h3 className="font-bold">{format(parseISO(day.date), "EEEE, MMMM d")}</h3>
            <span className="text-base-content/60 text-sm">
              {day.totalFilled}/{day.totalSlots} slots filled
            </span>
          </div>

          {/* Shift type sections */}
          <div className="divide-y divide-base-200">
            {day.types.map((type) => (
              <div key={type.name} className="px-4 py-3">
                <div className="mb-2 flex items-center gap-2">
                  <h4 className="font-semibold text-sm">{type.name}</h4>
                  <span className="text-base-content/50 text-xs">
                    {type.shifts.length} shift{type.shifts.length !== 1 ? "s" : ""}
                  </span>
                </div>

                <div className="space-y-2">
                  {type.shifts.map((shift) => {
                    return (
                      <div key={shift.id} className="rounded-lg bg-base-200/50 px-3 py-2">
                        <div className="flex items-center justify-between">
                          <div className="flex items-center gap-3">
                            <span className="font-mono text-xs">
                              {shift.start_time.slice(0, 5)}–{shift.end_time.slice(0, 5)}
                            </span>
                            <StatusBadge count={shift.signups.length} max={shift.max_slots} />
                            <span className="text-base-content/60 text-xs">
                              {shift.signups.length}/{shift.max_slots}
                            </span>
                          </div>
                          {onDeleteShift && (
                            <Button
                              type="button"
                              variant="ghost"
                              size="xs"
                              className="text-error"
                              onClick={() => onDeleteShift(shift.id)}
                              title="Delete shift"
                            >
                              <Trash2 className="h-3 w-3" />
                            </Button>
                          )}
                        </div>

                        {shift.signups.length > 0 && (
                          <div className="mt-1.5 flex flex-wrap gap-1">
                            {shift.signups.map((s) => {
                              const roleEntry = (
                                roleLabels as { value: string; label?: string; isLead?: boolean }[]
                              ).find((r) => r.value === s.role);
                              const roleLabel = s.role && s.role !== "volunteer" ? roleEntry?.label : null;
                              const isLead = roleEntry?.isLead ?? s.role === "lead";
                              return (
                                <span
                                  key={s.id}
                                  className={`badge badge-sm ${isLead ? "badge-primary" : "badge-ghost"}`}
                                  title={roleLabel ? `${s.member_name} (${roleLabel})` : s.member_name}
                                >
                                  {s.member_name.split(" ")[0]}
                                  {roleLabel && <span className="ml-0.5 text-[10px] opacity-70">({roleLabel})</span>}
                                </span>
                              );
                            })}
                          </div>
                        )}

                        {shift.notes && <p className="mt-1 text-base-content/50 text-xs">{shift.notes}</p>}
                      </div>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

const DEFAULT_ROLE_LABELS = SHIFT_ROLES as { value: string; label: string; group: string; isLead?: boolean }[];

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
  const roleList = shiftRoles ?? DEFAULT_ROLE_LABELS;
  const [viewMode, setViewMode] = useState<"table" | "grouped">("table");
  const [sortField, setSortField] = useState<SortField>("date");
  const [sortDir, setSortDir] = useState<SortDirection>("asc");
  const [filterType, setFilterType] = useState<string>("all");
  const [filterStatus, setFilterStatus] = useState<string>("all");
  const [expandedShiftId, setExpandedShiftId] = useState<string | null>(null);
  const [addingToShiftId, setAddingToShiftId] = useState<string | null>(null);
  const [availableMembers, setAvailableMembers] = useState<{ id: string; name: string; email?: string | null }[]>([]);
  const [isFetchingMembers, setIsFetchingMembers] = useState(false);
  const [selectedMemberId, setSelectedMemberId] = useState<string>("");
  const [memberSearch, setMemberSearch] = useState("");
  const [showMemberDropdown, setShowMemberDropdown] = useState(false);
  const [editingShiftId, setEditingShiftId] = useState<string | null>(null);
  const [editForm, setEditForm] = useState({ max_slots: 0, notes: "", start_time: "", end_time: "" });
  const [isSavingEdit, setIsSavingEdit] = useState(false);
  const [addMemberError, setAddMemberError] = useState<string | null>(null);

  // Filter available members by search query
  const filteredMembers = useMemo(() => {
    if (!memberSearch.trim()) return availableMembers;
    const q = memberSearch.toLowerCase();
    return availableMembers.filter((m) => m.name.toLowerCase().includes(q) || m.email?.toLowerCase().includes(q));
  }, [availableMembers, memberSearch]);

  // Group signups by member tag for the currently expanded shift
  const expandedShiftGroups = useMemo(() => {
    if (!memberTags || !expandedShiftId) return null;
    const shift = shifts.find((s) => s.id === expandedShiftId);
    if (!shift || shift.signups.length === 0) return null;

    const groups = new Map<string | null, { color: string; signups: Signup[] }>();
    for (const s of shift.signups) {
      const tags = s.user_id ? memberTags[s.user_id] : undefined;
      const tagName = tags?.[0]?.name ?? null;
      const tagColor = tags?.[0]?.color ?? "neutral";
      if (!groups.has(tagName)) groups.set(tagName, { color: tagColor, signups: [] });
      groups.get(tagName)?.signups.push(s);
    }

    // Named tags first (alphabetical), untagged last
    return [...groups.entries()]
      .sort(([a], [b]) => {
        if (a === null && b === null) return 0;
        if (a === null) return 1;
        if (b === null) return -1;
        return a.localeCompare(b);
      })
      .map(([tagName, { color, signups }]) => ({ tagName, tagColor: color, signups }));
  }, [shifts, expandedShiftId, memberTags]);

  // Close dropdown on click outside
  const dropdownRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        setShowMemberDropdown(false);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  // Unique shift types for filter dropdown
  const shiftTypes = useMemo(() => [...new Set(shifts.map((s) => s.shift_type_name))].sort(), [shifts]);

  // Filter
  const filtered = useMemo(() => {
    return shifts.filter((s) => {
      if (filterType !== "all" && s.shift_type_name !== filterType) return false;
      if (filterStatus !== "all") {
        const { status } = getShiftCoverageStatus(s.signups.length, s.max_slots);
        if (filterStatus === "empty" && s.signups.length !== 0) return false;
        if (filterStatus === "partial" && (status !== "understaffed" || s.signups.length === 0)) return false;
        if (filterStatus === "full" && status !== "full") return false;
      }
      return true;
    });
  }, [shifts, filterType, filterStatus]);

  // Sort
  const sorted = useMemo(() => {
    const arr = [...filtered];
    arr.sort((a, b) => {
      let cmp = 0;
      switch (sortField) {
        case "date":
          cmp = a.shift_date.localeCompare(b.shift_date) || a.start_time.localeCompare(b.start_time);
          break;
        case "time":
          cmp = a.start_time.localeCompare(b.start_time);
          break;
        case "type":
          cmp = a.shift_type_name.localeCompare(b.shift_type_name);
          break;
        case "filled":
          cmp = a.signups.length / a.max_slots - b.signups.length / b.max_slots;
          break;
        case "status": {
          const aStatus = getShiftCoverageStatus(a.signups.length, a.max_slots).status;
          const bStatus = getShiftCoverageStatus(b.signups.length, b.max_slots).status;
          const order = { understaffed: 0, full: 1, overstaffed: 2 };
          cmp = order[aStatus] - order[bStatus];
          break;
        }
      }
      return sortDir === "asc" ? cmp : -cmp;
    });
    return arr;
  }, [filtered, sortField, sortDir]);

  function toggleSort(field: SortField) {
    if (sortField === field) {
      setSortDir((d) => (d === "asc" ? "desc" : "asc"));
    } else {
      setSortField(field);
      setSortDir("asc");
    }
  }

  function SortIcon({ field }: { field: SortField }) {
    if (sortField !== field) return <ArrowUpDown className="h-3 w-3 opacity-30" />;
    return sortDir === "asc" ? <ArrowUp className="h-3 w-3" /> : <ArrowDown className="h-3 w-3" />;
  }

  async function handleRemoveSignup(signupId: string) {
    onOptimisticRemoveSignup?.(signupId);
    await onRemoveSignup?.(signupId);
  }

  async function handleDeleteShift(shiftId: string) {
    onOptimisticRemoveShift?.(shiftId);
    await onDeleteShift?.(shiftId);
    if (expandedShiftId === shiftId) setExpandedShiftId(null);
  }

  async function handleUpdateRole(signupId: string, newRole: string) {
    await onUpdateRole?.(signupId, newRole);
  }

  function startEditingShift(shift: Shift) {
    setEditingShiftId(shift.id);
    setEditForm({
      max_slots: shift.max_slots,
      notes: shift.notes || "",
      start_time: shift.start_time,
      end_time: shift.end_time,
    });
  }

  async function saveShiftEdit(shiftId: string) {
    if (!onUpdateShift) return;
    setIsSavingEdit(true);
    await onUpdateShift(shiftId, {
      max_slots: editForm.max_slots,
      notes: editForm.notes || undefined,
      start_time: editForm.start_time,
      end_time: editForm.end_time,
    });
    setEditingShiftId(null);
    setIsSavingEdit(false);
  }

  async function prepareAddMember(shift: Shift) {
    setAddingToShiftId(shift.id);
    setAddMemberError(null);
    setIsFetchingMembers(true);
    setAvailableMembers([]);
    setSelectedMemberId("");
    setMemberSearch("");
    setShowMemberDropdown(false);

    if (fetchAvailableMembers) {
      const { members } = await fetchAvailableMembers(shift.shift_date);
      if (members) {
        setAvailableMembers(members);
      }
    }
    setIsFetchingMembers(false);
  }

  async function handleAddMember(shiftId: string) {
    if (!selectedMemberId || !onAssignMember) return;

    setAddMemberError(null);
    const result = await onAssignMember(shiftId, selectedMemberId);
    if (!result.success) {
      setAddMemberError(result.error);
      return;
    }
    if (result.data?.conflictType === "availability") {
      setAddMemberError(result.data.error ?? "Member is unavailable for this shift date");
      return;
    }
    setAddingToShiftId(null);
  }

  // Stats
  const totalShifts = filtered.length;
  const emptyShifts = filtered.filter((s) => s.signups.length === 0).length;
  const fullShifts = filtered.filter(
    (s) => getShiftCoverageStatus(s.signups.length, s.max_slots).status === "full",
  ).length;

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
