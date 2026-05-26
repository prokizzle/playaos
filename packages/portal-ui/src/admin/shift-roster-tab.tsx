"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import type { RosterMember, RosterShelter } from "@playa-os/portal-data/shifts/roster-types";
import { logError } from "@playa-os/portal-infra/errors/logger";
import { useRealtimeShifts } from "@playa-os/portal-infra/realtime/use-realtime-shifts";
import { Badge, Button } from "@playaos/ui-kit";
import { CheckSquare, Square, UserPlus, Users } from "lucide-react";

type QuotaFilter = "all" | "needs_service" | "needs_dinner" | "unassigned";
const EMPTY_SHIFTS: [] = [];

interface ShiftRosterTabProps {
  fetchRoster: () => Promise<{ roster?: RosterShelter[]; error?: string }>;
  onAssignSelected: (memberIds: string[]) => void;
}

function QuotaBadge({ quota }: { quota: RosterMember["quota"] }) {
  return (
    <div className="flex gap-1">
      <Badge
        tone={quota.serviceComplete ? "success" : "error"}
        size="sm"
        title={quota.serviceComplete ? "Service shift done" : "Needs service shift"}
      >
        {quota.serviceComplete ? "S ✓" : "S ✗"}
      </Badge>
      <Badge
        tone={quota.dinnerComplete ? "success" : "error"}
        size="sm"
        title={quota.dinnerComplete ? "Dinner shift done" : "Needs dinner shift"}
      >
        {quota.dinnerComplete ? "D ✓" : "D ✗"}
      </Badge>
    </div>
  );
}

export function ShiftRosterTab({ fetchRoster, onAssignSelected }: ShiftRosterTabProps) {
  const [roster, setRoster] = useState<RosterShelter[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [filter, setFilter] = useState<QuotaFilter>("all");

  const loadRoster = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    const result = await fetchRoster();
    setIsLoading(false);

    if (result.error) {
      setError(result.error);
    } else if (result.roster) {
      setRoster(result.roster);
    }
  }, [fetchRoster]);

  useEffect(() => {
    loadRoster().catch((error) => {
      logError(error, { action: "ShiftRosterTab.loadRoster" });
    });
  }, [loadRoster]);

  // Auto-refresh roster when shift_signups change via Realtime
  const loadRosterRef = useRef(loadRoster);
  loadRosterRef.current = loadRoster;

  const realtimeData = useRealtimeShifts({ initialData: EMPTY_SHIFTS, enabled: true });
  const prevRealtimeDataRef = useRef(realtimeData);

  useEffect(() => {
    if (realtimeData !== prevRealtimeDataRef.current && realtimeData !== undefined) {
      prevRealtimeDataRef.current = realtimeData;
      loadRosterRef.current().catch((err) => {
        logError(err, { action: "ShiftRosterTab.realtimeRefresh" });
      });
    }
  }, [realtimeData]);

  function matchesFilter(member: RosterMember): boolean {
    switch (filter) {
      case "needs_service":
        return !member.quota.serviceComplete;
      case "needs_dinner":
        return !member.quota.dinnerComplete;
      case "unassigned":
        return member.quota.status === "none";
      default:
        return true;
    }
  }

  function toggleMember(id: string) {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  }

  function toggleShelter(members: RosterMember[]) {
    const filtered = members.filter(matchesFilter);
    const allSelected = filtered.every((m) => selectedIds.has(m.id));

    setSelectedIds((prev) => {
      const next = new Set(prev);
      for (const m of filtered) {
        if (allSelected) {
          next.delete(m.id);
        } else {
          next.add(m.id);
        }
      }
      return next;
    });
  }

  const totalVisible = roster.flatMap((s) => s.members).filter(matchesFilter).length;

  if (isLoading) {
    return (
      <div className="flex justify-center py-12">
        <span className="loading loading-spinner loading-lg" />
      </div>
    );
  }

  if (error) {
    return (
      <div className="alert alert-error">
        <span>{error}</span>
        <Button type="button" size="sm" onClick={loadRoster}>
          Retry
        </Button>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Filter bar */}
      <div className="flex items-center justify-between">
        <div className="join">
          {(
            [
              { value: "all", label: "All" },
              { value: "needs_service", label: "Needs Service" },
              { value: "needs_dinner", label: "Needs Dinner" },
              { value: "unassigned", label: "Unassigned" },
            ] as const
          ).map((f) => (
            <Button
              key={f.value}
              type="button"
              size="sm"
              className={`join-item ${filter === f.value ? "btn-active" : ""}`}
              onClick={() => setFilter(f.value)}
            >
              {f.label}
            </Button>
          ))}
        </div>

        <span className="text-base-content/60 text-sm">{totalVisible} members</span>
      </div>

      {/* Shelter groups */}
      {roster.map((shelter) => {
        const filteredMembers = shelter.members.filter(matchesFilter);
        if (filteredMembers.length === 0) return null;

        const allShelterSelected = filteredMembers.every((m) => selectedIds.has(m.id));

        return (
          <div key={shelter.shelterId ?? "no-shelter"} className="card bg-base-100 shadow-sm">
            <div className="card-body p-4">
              {/* Shelter header */}
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Button
                    type="button"
                    variant="ghost"
                    size="xs"
                    className="btn-square"
                    onClick={() => toggleShelter(shelter.members)}
                    title={allShelterSelected ? "Deselect shelter" : "Select shelter"}
                  >
                    {allShelterSelected ? (
                      <CheckSquare className="h-4 w-4 text-primary" />
                    ) : (
                      <Square className="h-4 w-4" />
                    )}
                  </Button>
                  <Users className="h-4 w-4 text-base-content/40" />
                  <h3 className="font-semibold">{shelter.shelterName ?? "No Shelter"}</h3>
                  <Badge tone="ghost" size="sm">
                    {filteredMembers.length}
                  </Badge>
                </div>
              </div>

              {/* Members */}
              <ul className="mt-2 space-y-1">
                {filteredMembers.map((member) => (
                  <li key={member.id} className="flex items-center gap-3 rounded px-2 py-1 hover:bg-base-200">
                    <input
                      type="checkbox"
                      className="checkbox checkbox-sm checkbox-primary"
                      checked={selectedIds.has(member.id)}
                      onChange={() => toggleMember(member.id)}
                    />
                    <span className="flex-1 text-sm">{member.name}</span>
                    <QuotaBadge quota={member.quota} />
                    {member.arrival_date && member.departure_date && (
                      <span className="hidden text-base-content/40 text-xs sm:inline">
                        {member.arrival_date} → {member.departure_date}
                      </span>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          </div>
        );
      })}

      {/* Sticky action bar */}
      {selectedIds.size > 0 && (
        <div className="sticky bottom-4 z-20 flex items-center justify-between rounded-lg bg-primary p-3 text-primary-content shadow-lg">
          <span className="font-medium">
            {selectedIds.size} member{selectedIds.size !== 1 ? "s" : ""} selected
          </span>
          <div className="flex gap-2">
            <Button type="button" variant="ghost" size="sm" onClick={() => setSelectedIds(new Set())}>
              Clear
            </Button>
            <Button
              type="button"
              size="sm"
              className="bg-primary-content text-primary"
              onClick={() => onAssignSelected(Array.from(selectedIds))}
            >
              <UserPlus className="h-4 w-4" />
              Assign to Shift
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
