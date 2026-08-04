"use client";

import { useCallback, useEffect, useMemo, useRef, useState, useTransition } from "react";

import type { ShelterForShift } from "@playa-os/portal-data/shifts/roster-types";
import { validateShiftAssignment } from "@playa-os/portal-data/shifts/utils";
import { logError } from "@playa-os/portal-infra/errors/logger";
import { Button } from "@playaos/ui-kit";
import { Home, Users } from "lucide-react";

import { AssignMemberTab } from "./assign-member-modal/member-tab";
import { AssignShelterTab } from "./assign-member-modal/shelter-tab";
import type { AssignMemberModalProps, Member } from "./assign-member-modal/types";

export function AssignMemberModal({
  shiftId,
  shiftDate,
  shiftTypeName,
  onClose,
  onAssign,
  fetchAvailableMembers,
  fetchAvailableShelters,
  onAssignShelter,
}: AssignMemberModalProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [members, setMembers] = useState<Member[]>([]);
  const [filteredMembers, setFilteredMembers] = useState<Member[]>([]);
  const [searchQuery, setSearchQuery] = useState("");
  const [showOnlyAvailable, setShowOnlyAvailable] = useState(true);
  const [dietaryFilter, setDietaryFilter] = useState<"all" | "vegan" | "vegetarian" | "gluten-free">("all");
  const [capabilityFilter, setCapabilityFilter] = useState<"all" | "lead" | "grill_master" | "batter_maker" | "dj">(
    "all",
  );
  const [isLoading, setIsLoading] = useState(false);
  const [isPending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [assigningId, setAssigningId] = useState<string | null>(null);
  const [pendingForceAssign, setPendingForceAssign] = useState<{
    memberId: string;
    memberName: string;
    error: string;
  } | null>(null);
  const [activeTab, setActiveTab] = useState<"members" | "shelters">("members");
  const [shelters, setShelters] = useState<ShelterForShift[]>([]);
  const [assigningShelterId, setAssigningShelterId] = useState<string | null>(null);
  const [pendingShelterForce, setPendingShelterForce] = useState<{
    shelterId: string;
    shelterName: string;
    error: string;
  } | null>(null);

  const hasShelterSupport = !!fetchAvailableShelters && !!onAssignShelter;

  const loadMembers = useCallback(async () => {
    setIsLoading(true);
    setError(null);

    // Load members and shelters in parallel so "By Member" tab can group by shelter
    const memberPromise = fetchAvailableMembers(shiftDate);
    const shelterPromise = fetchAvailableShelters
      ? fetchAvailableShelters(shiftDate)
      : Promise.resolve({ shelters: [] as ShelterForShift[] });

    const [memberResult, shelterResult] = await Promise.all([memberPromise, shelterPromise]);

    setIsLoading(false);

    if (memberResult.error) {
      setError(memberResult.error);
    } else if (memberResult.members) {
      setMembers(memberResult.members);
    }

    if (shelterResult.shelters) {
      setShelters(shelterResult.shelters);
    }
  }, [fetchAvailableMembers, fetchAvailableShelters, shiftDate]);

  // Show dialog when shiftId is provided
  useEffect(() => {
    if (shiftId && dialogRef.current && !dialogRef.current.open) {
      dialogRef.current.showModal();
      loadMembers().catch((error) => {
        logError(error, { action: "AssignMemberModal.loadMembers" });
      });
    }
    if (!shiftId && dialogRef.current?.open) {
      dialogRef.current.close();
    }
  }, [shiftId, loadMembers]);

  // Filter members based on search, availability, and dietary restrictions
  useEffect(() => {
    let result = members;

    // Filter by search query
    if (searchQuery) {
      const query = searchQuery.toLowerCase();
      result = result.filter((m) => (m.name ?? "").toLowerCase().includes(query));
    }

    // Filter by availability (Who is Here?)
    if (showOnlyAvailable) {
      result = result.filter((m) => {
        const validation = validateShiftAssignment(shiftDate, {
          arrival_date: m.arrival_date,
          departure_date: m.departure_date,
        });
        return validation.valid;
      });
    }

    // Filter by dietary restrictions per NotebookLM
    if (dietaryFilter !== "all") {
      result = result.filter((m) => {
        const restrictions = m.dietary_restrictions || [];
        const lowerRestrictions = restrictions.map((r) => r.toLowerCase());
        if (dietaryFilter === "vegan") {
          return lowerRestrictions.includes("vegan");
        }
        if (dietaryFilter === "vegetarian") {
          return lowerRestrictions.includes("vegetarian") || lowerRestrictions.includes("vegan");
        }
        if (dietaryFilter === "gluten-free") {
          return lowerRestrictions.some((r) => r.includes("gluten"));
        }
        return true;
      });
    }

    // Filter by role capabilities per NotebookLM
    if (capabilityFilter !== "all") {
      result = result.filter((m) => {
        const capabilities = m.shift_capabilities || [];
        return capabilities.includes(capabilityFilter);
      });
    }

    setFilteredMembers(result);
  }, [members, searchQuery, showOnlyAvailable, dietaryFilter, capabilityFilter, shiftDate]);

  // Build member-to-shelter lookup from shelter data
  const memberShelterMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const shelter of shelters) {
      for (const m of shelter.members) {
        map.set(m.id, shelter.name);
      }
    }
    return map;
  }, [shelters]);

  // Group filtered members by shelter
  const groupedMembers = useMemo(() => {
    if (shelters.length === 0) {
      // No shelter data — return single group (flat list)
      return [{ shelterName: null as string | null, members: filteredMembers }];
    }

    const groups = new Map<string | null, Member[]>();
    for (const member of filteredMembers) {
      const shelterName = memberShelterMap.get(member.id) ?? null;
      const list = groups.get(shelterName) || [];
      list.push(member);
      groups.set(shelterName, list);
    }

    // Sort: named shelters alphabetically, "No Shelter" last
    return [...groups.entries()]
      .sort(([a], [b]) => {
        if (a === null && b === null) return 0;
        if (a === null) return 1;
        if (b === null) return -1;
        return a.localeCompare(b);
      })
      .map(([shelterName, members]) => ({ shelterName, members }));
  }, [filteredMembers, shelters, memberShelterMap]);

  async function handleAssign(memberId: string, forceAssign = false) {
    if (!shiftId) return;

    setAssigningId(memberId);
    setPendingForceAssign(null);

    startTransition(async () => {
      const result = await onAssign(shiftId, memberId, { forceAssign });
      setAssigningId(null);

      // Check for soft availability conflict (returned as success with conflictType)
      if (result.success && result.data?.conflictType === "availability" && !forceAssign) {
        const member = members.find((m) => m.id === memberId);
        setPendingForceAssign({
          memberId,
          memberName: member?.name || "Unknown",
          error: result.data.error ?? "Member unavailable for this shift date",
        });
      } else if (result.success && !result.data?.conflictType) {
        handleClose();
      } else if (!result.success) {
        setError(result.error);
      }
    });
  }

  function handleForceAssign() {
    if (pendingForceAssign) {
      handleAssign(pendingForceAssign.memberId, true);
    }
  }

  function cancelForceAssign() {
    setPendingForceAssign(null);
    setPendingShelterForce(null);
  }

  function handleTabSwitch(tab: "members" | "shelters") {
    setActiveTab(tab);
    setError(null);
    setPendingForceAssign(null);
    setPendingShelterForce(null);
  }

  async function handleAssignShelter(shelterId: string, forceAssign = false) {
    if (!shiftId || !onAssignShelter) return;

    setAssigningShelterId(shelterId);
    setPendingShelterForce(null);

    startTransition(async () => {
      const result = await onAssignShelter(shiftId, shelterId, { forceAssign });
      setAssigningShelterId(null);

      // Check for soft shelter availability conflict (returned as success with conflictType)
      if (result.success && result.data?.conflictType === "shelter_availability" && !forceAssign) {
        const shelter = shelters.find((s) => s.id === shelterId);
        setPendingShelterForce({
          shelterId,
          shelterName: shelter?.name || "Unknown",
          error: `${result.data.unavailableCount} of ${result.data.totalCount} shelter members unavailable for this date`,
        });
      } else if (result.success && !result.data?.conflictType) {
        handleClose();
      } else if (!result.success) {
        setError(result.error);
      }
    });
  }

  function handleClose() {
    setSearchQuery("");
    setMembers([]);
    setShelters([]);
    setActiveTab("members");
    setError(null);
    setPendingForceAssign(null);
    setPendingShelterForce(null);
    dialogRef.current?.close();
    onClose();
  }

  function getMemberAvailabilityStatus(member: Member): { available: boolean; reason?: string } {
    const validation = validateShiftAssignment(shiftDate, {
      arrival_date: member.arrival_date,
      departure_date: member.departure_date,
    });

    if (validation.valid) {
      return { available: true };
    }

    return { available: false, reason: validation.error };
  }

  if (!shiftId) return null;

  return (
    <dialog ref={dialogRef} className="modal">
      <div className="modal-box max-w-lg">
        <h3 className="mb-2 font-bold text-lg">Assign to Shift</h3>
        <p className="mb-4 text-base-content/60 text-sm">
          {shiftTypeName} on {shiftDate}
        </p>

        {/* Tab toggle — only show if shelter support is available */}
        {hasShelterSupport && (
          <div role="tablist" className="tabs tabs-bordered mb-4">
            <button
              type="button"
              role="tab"
              className={`tab gap-2 ${activeTab === "members" ? "tab-active" : ""}`}
              onClick={() => handleTabSwitch("members")}
            >
              <Users className="h-4 w-4" />
              By Member
            </button>
            <button
              type="button"
              role="tab"
              className={`tab gap-2 ${activeTab === "shelters" ? "tab-active" : ""}`}
              onClick={() => handleTabSwitch("shelters")}
            >
              <Home className="h-4 w-4" />
              By Shelter
            </button>
          </div>
        )}

        {error && (
          <div className="alert alert-error mb-4">
            <span>{error}</span>
          </div>
        )}

        {/* Shelter Force Assign Confirmation */}
        {pendingShelterForce && (
          <div className="alert alert-warning mb-4">
            <div className="flex w-full flex-col gap-2">
              <p className="font-medium">Availability Conflict</p>
              <p className="text-sm">{pendingShelterForce.error}</p>
              <p className="text-sm">
                Assign all members of <strong>{pendingShelterForce.shelterName}</strong> anyway?
              </p>
              <div className="mt-2 flex gap-2">
                <Button
                  type="button"
                  variant="warning"
                  size="sm"
                  onClick={() => handleAssignShelter(pendingShelterForce.shelterId, true)}
                  disabled={isPending}
                >
                  {isPending ? <span className="loading loading-spinner loading-sm" /> : null}
                  Force Assign All
                </Button>
                <Button type="button" variant="ghost" size="sm" onClick={cancelForceAssign} disabled={isPending}>
                  Cancel
                </Button>
              </div>
            </div>
          </div>
        )}

        {/* Force Assign Confirmation */}
        {pendingForceAssign && (
          <div className="alert alert-warning mb-4">
            <div className="flex w-full flex-col gap-2">
              <p className="font-medium">Availability Conflict</p>
              <p className="text-sm">{pendingForceAssign.error}</p>
              <p className="text-sm">
                Do you want to assign <strong>{pendingForceAssign.memberName}</strong> anyway?
              </p>
              <div className="mt-2 flex gap-2">
                <Button type="button" variant="warning" size="sm" onClick={handleForceAssign} disabled={isPending}>
                  {isPending ? <span className="loading loading-spinner loading-sm" /> : null}
                  Force Assign
                </Button>
                <Button type="button" variant="ghost" size="sm" onClick={cancelForceAssign} disabled={isPending}>
                  Cancel
                </Button>
              </div>
            </div>
          </div>
        )}

        {activeTab === "shelters" && hasShelterSupport && (
          <AssignShelterTab
            isLoading={isLoading}
            shelters={shelters}
            isPending={isPending}
            assigningShelterId={assigningShelterId}
            onAssignShelter={(id) => {
              void handleAssignShelter(id);
            }}
          />
        )}

        {activeTab === "members" && (
          <AssignMemberTab
            isLoading={isLoading}
            members={members}
            sheltersCount={shelters.length}
            filteredMembers={filteredMembers}
            searchQuery={searchQuery}
            setSearchQuery={setSearchQuery}
            showOnlyAvailable={showOnlyAvailable}
            setShowOnlyAvailable={setShowOnlyAvailable}
            dietaryFilter={dietaryFilter}
            setDietaryFilter={setDietaryFilter}
            capabilityFilter={capabilityFilter}
            setCapabilityFilter={setCapabilityFilter}
            groupedMembers={groupedMembers}
            getMemberAvailabilityStatus={getMemberAvailabilityStatus}
            isPending={isPending}
            assigningId={assigningId}
            onAssign={(id) => {
              void handleAssign(id);
            }}
          />
        )}

        {/* Actions */}
        <div className="modal-action">
          <Button type="button" onClick={handleClose}>
            Cancel
          </Button>
        </div>
      </div>

      <form method="dialog" className="modal-backdrop">
        <button type="submit" onClick={handleClose}>
          close
        </button>
      </form>
    </dialog>
  );
}
