"use client";

import type { JSX } from "react";

import type { ShelterForShift } from "@playa-os/portal-data/shifts/roster-types";
import { Button } from "@playaos/ui-kit";
import { Home, UserPlus } from "lucide-react";

export interface AssignShelterTabProps {
  isLoading: boolean;
  shelters: ShelterForShift[];
  isPending: boolean;
  assigningShelterId: string | null;
  onAssignShelter: (shelterId: string) => void;
}

export function AssignShelterTab({
  isLoading,
  shelters,
  isPending,
  assigningShelterId,
  onAssignShelter,
}: AssignShelterTabProps): JSX.Element {
  return (
    <div className="max-h-80 overflow-y-auto">
      {isLoading ? (
        <div className="flex justify-center py-8">
          <span className="loading loading-spinner loading-md" />
        </div>
      ) : shelters.length === 0 ? (
        <p className="py-8 text-center text-base-content/60">No shelters with active members found</p>
      ) : (
        <ul className="space-y-2">
          {shelters.map((shelter) => (
            <li key={shelter.id} className="rounded-lg bg-base-200 p-3">
              <div className="flex items-center justify-between">
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <Home className="h-4 w-4 text-base-content/60" />
                    <p className="font-medium">{shelter.name}</p>
                  </div>
                  <div className="mt-1 flex flex-wrap gap-1">
                    {shelter.members.map((m) => (
                      <span
                        key={m.id}
                        className={`badge badge-sm ${m.available ? "badge-success" : "badge-warning"}`}
                        title={m.available ? "Available" : m.reason || "Unavailable"}
                      >
                        {m.name}
                      </span>
                    ))}
                  </div>
                  <p className="mt-1 text-base-content/50 text-xs">
                    {shelter.availableCount}/{shelter.members.length} available
                  </p>
                </div>
                <Button
                  type="button"
                  variant={shelter.allAvailable ? "primary" : "warning"}
                  size="sm"
                  className="gap-1"
                  onClick={() => onAssignShelter(shelter.id)}
                  disabled={isPending}
                >
                  {isPending && assigningShelterId === shelter.id ? (
                    <span className="loading loading-spinner loading-sm" />
                  ) : (
                    <UserPlus className="h-4 w-4" />
                  )}
                  Assign All
                </Button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
