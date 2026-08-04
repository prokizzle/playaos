"use client";

import { useEffect, useMemo, useRef, useState } from "react";

import { getShiftCoverageStatus } from "@playa-os/portal-data/shifts/utils";

import { DEFAULT_ROLE_LABELS } from "./shift-roles";
import type { Shift, ShiftTableViewProps, Signup, SortDirection, SortField } from "./types";

export function useShiftTableState({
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
}: Omit<ShiftTableViewProps, "currentUserId">) {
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

  const filteredMembers = useMemo(() => {
    if (!memberSearch.trim()) return availableMembers;
    const q = memberSearch.toLowerCase();
    return availableMembers.filter((m) => m.name.toLowerCase().includes(q) || m.email?.toLowerCase().includes(q));
  }, [availableMembers, memberSearch]);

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

    return [...groups.entries()]
      .sort(([a], [b]) => {
        if (a === null && b === null) return 0;
        if (a === null) return 1;
        if (b === null) return -1;
        return a.localeCompare(b);
      })
      .map(([tagName, { color, signups }]) => ({ tagName, tagColor: color, signups }));
  }, [shifts, expandedShiftId, memberTags]);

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

  const shiftTypes = useMemo(() => [...new Set(shifts.map((s) => s.shift_type_name))].sort(), [shifts]);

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
        case "filled": {
          // max_slots can be 0 from partial migrations or bad data; x/0 yields
          // Infinity or NaN, and NaN comparisons make the sort order arbitrary.
          const ratio = (s: Shift) => (s.max_slots > 0 ? s.signups.length / s.max_slots : 0);
          cmp = ratio(a) - ratio(b);
          break;
        }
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

  async function handleRemoveSignup(signupId: string) {
    onOptimisticRemoveSignup?.(signupId);
    await onRemoveSignup?.(signupId);
  }

  async function handleDeleteShift(shiftId: string) {
    onOptimisticRemoveShift?.(shiftId);
    await onDeleteShift?.(shiftId);
    setExpandedShiftId((currentExpandedId) => (currentExpandedId === shiftId ? null : currentExpandedId));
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
    try {
      await onUpdateShift(shiftId, {
        max_slots: editForm.max_slots,
        notes: editForm.notes || undefined,
        start_time: editForm.start_time,
        end_time: editForm.end_time,
      });
      setEditingShiftId(null);
    } finally {
      // finally, not the happy path: a rejected save otherwise leaves the row
      // stuck in a saving state with no way back except a remount.
      setIsSavingEdit(false);
    }
  }

  async function prepareAddMember(shift: Shift) {
    setAddingToShiftId(shift.id);
    setAddMemberError(null);
    setIsFetchingMembers(true);
    setAvailableMembers([]);
    setSelectedMemberId("");
    setMemberSearch("");
    setShowMemberDropdown(false);

    try {
      if (fetchAvailableMembers) {
        const { members } = await fetchAvailableMembers(shift.shift_date);
        if (members) {
          setAvailableMembers(members);
        }
      }
    } finally {
      // A rejected fetch otherwise leaves the picker spinning forever.
      setIsFetchingMembers(false);
    }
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

  const totalShifts = filtered.length;
  const emptyShifts = filtered.filter((s) => s.signups.length === 0).length;
  const fullShifts = filtered.filter(
    (s) => getShiftCoverageStatus(s.signups.length, s.max_slots).status === "full",
  ).length;

  return {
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
  };
}
