import type { ShelterForShift } from "@playa-os/portal-data/shifts/roster-types";
import type { Result } from "@playa-os/portal-infra/errors/result";

export interface Member {
  id: string;
  name: string | null;
  arrival_date: string | null;
  departure_date: string | null;
  dietary_restrictions?: string[] | null;
  shift_capabilities?: string[] | null;
}

export interface AssignMemberModalProps {
  shiftId: string | null;
  shiftDate: string;
  shiftTypeName: string;
  onClose: () => void;
  onAssign: (
    shiftId: string,
    userId: string,
    options?: { forceAssign?: boolean },
  ) => Promise<Result<{ conflictType?: "availability"; error?: string } | undefined>>;
  fetchAvailableMembers: (shiftDate: string) => Promise<{ members?: Member[]; error?: string }>;
  fetchAvailableShelters?: (shiftDate: string) => Promise<{ shelters?: ShelterForShift[]; error?: string }>;
  onAssignShelter?: (
    shiftId: string,
    shelterId: string,
    options?: { forceAssign?: boolean },
  ) => Promise<
    Result<{ conflictType?: "shelter_availability"; unavailableCount?: number; totalCount?: number } | undefined>
  >;
}
