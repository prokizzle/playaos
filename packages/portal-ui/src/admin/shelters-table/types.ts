import type { Result } from "@playa-os/portal-infra/errors/result";

export interface SheltersTableActions {
  updateShelter: (
    shelterId: string,
    data: {
      name?: string | null;
      max_occupants?: number;
      rv_length_ft?: number | null;
      rv_amperage?: number | null;
      shelter_length_ft?: number | null;
      shelter_width_ft?: number | null;
      shelter_height_ft?: number | null;
      needs_power?: boolean;
      needs_pumping?: boolean;
      shelter_description?: string | null;
    },
  ) => Promise<Result<{ feeSyncMessage?: string }>>;
  approveShelterAssignment: (assignmentId: string) => Promise<Result<unknown>>;
  removeShelterAssignment: (assignmentId: string) => Promise<Result<unknown>>;
  adminDeleteShelter: (shelterId: string) => Promise<Result<unknown>>;
}

export interface ShelterMember {
  assignment_id: string;
  id: string;
  name: string;
  is_owner: boolean;
  status: string;
}

export interface Shelter {
  id: string;
  name: string | null;
  shelter_type: string;
  rv_length_ft: number | null;
  rv_amperage: number | null;
  shelter_length_ft: number | null;
  shelter_width_ft: number | null;
  shelter_height_ft: number | null;
  needs_power: boolean;
  needs_pumping: boolean;
  shelter_description: string | null;
  max_occupants: number;
  rv_dues_paid: boolean | null;
  owner_name: string;
  members: ShelterMember[];
}

export interface SheltersTableProps {
  shelters: Shelter[];
  /** Omit for a read-only table (an archived event): no edit, approve, remove or delete controls. */
  actions?: SheltersTableActions;
}

export const SHELTER_TYPE_LABELS: Record<string, string> = {
  rv: "RV (Motorhome)",
  trailer: "Trailer",
  tent: "Tent",
  shiftpod: "Shiftpod",
  hexayurt: "Hexayurt",
  car: "Car",
  truck: "Truck",
  van: "Van",
  other: "Other",
};

export const TYPE_DISPLAY_ORDER = ["rv", "trailer", "shiftpod", "tent", "hexayurt", "car", "truck", "van", "other"];
