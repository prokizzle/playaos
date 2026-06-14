export interface ShelterForShift {
  id: string;
  name: string;
  shelter_type: string;
  members: Array<{
    id: string;
    name: string;
    available: boolean;
    reason?: string;
  }>;
  allAvailable: boolean;
  availableCount: number;
}

export interface RosterMember {
  id: string;
  name: string;
  arrival_date: string | null;
  departure_date: string | null;
  quota: {
    totalCompleted: number;
    required: number;
    isComplete: boolean;
    status: "complete" | "incomplete" | "none";
    completedShiftTypes: Array<{ typeName: string; count: number }>;
  };
}

export interface RosterShelter {
  shelterId: string | null;
  shelterName: string | null;
  members: RosterMember[];
}
