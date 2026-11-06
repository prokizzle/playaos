import type { OnboardingActionResult } from "@playaos/ui";
export type Result<T = void> = OnboardingActionResult<T>;
export type AttendanceResponse = "attending" | "not_attending" | "undecided";
export type ShelterType = "rv" | "shiftpod" | "tent" | "hexayurt" | "other" | "car" | "truck" | "van" | "trailer";
export interface RequiredProfileFields {
  first_name: string;
  last_name: string;
  phone: string;
  emergency_contact_name: string;
  emergency_contact_phone: string;
  /** Sent only when the gate asks for it; an absent key leaves the stored value unchanged. */
  dietary_restrictions?: string[];
  /** Sent only when the gate asks for it; an absent key leaves the stored value unchanged. */
  tshirt_size?: string;
  transport_mode: string;
}
export interface CreateShelterInput {
  name: string;
  shelter_type: string;
  max_occupants: number;
  hasSpaceForOthers?: boolean;
}
export interface RvShelterData {
  name: string;
  rv_length_ft: number;
  rv_amperage: 30 | 50;
  max_occupants: number;
  rv_dues_payer_user_id: string | null;
  mate_user_ids: string[];
  hasSpaceForOthers?: boolean;
  askingPrice?: number | null;
}
