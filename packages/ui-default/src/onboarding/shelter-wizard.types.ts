import type { CreateShelterInput, Result, RvShelterData, ShelterType } from "./contracts";

export interface ShelterSearchResult {
  id: string;
  name: string;
  shelter_type: string;
  owner_name: string | null;
  current_occupants: number;
}

export interface ShelterWizardActions {
  generateShelterName?: (input: { shelterType: string; firstName: string }) => Promise<Result<{ name: string }>>;
  markShelterWizardDone: () => Promise<Result<void>>;
  createShelterAndMarkWizardDone: (data: CreateShelterInput) => Promise<Result<{ shareUrl: string | null }>>;
  createRvShelterAndMarkWizardDone: (
    data: RvShelterData,
  ) => Promise<Result<{ shareUrl: string | null; shelterId: string }>>;
  searchMembers: (query: string) => Promise<Array<{ id: string; name: string }>>;
  searchShelters: (query: string) => Promise<ShelterSearchResult[]>;
  requestJoinShelter: (shelterId: string) => Promise<Result<void>>;
  requestPayerShelter: (payerUserId: string) => Promise<Result<{ existingShelterId: string | null }>>;
  getPendingPayerRequests: () => Promise<Array<{ assignmentId: string; userId: string; name: string }>>;
  resolvePendingPayerRequests: (
    shelterId: string,
    decisions: Array<{ assignmentId: string; approved: boolean }>,
  ) => Promise<Result<void>>;
}

export type ShelterPath = "tent" | "rv" | "join";

export interface MemberSearchResult {
  id: string;
  name: string;
}

export interface TentFormState {
  name: string;
  shelter_type: ShelterType;
  max_occupants: number;
  has_space_for_others: boolean;
}

export type RvStep = "payer" | "details";

export interface PendingPayerRequest {
  assignmentId: string;
  userId: string;
  name: string;
}

export interface RvFormProps {
  actions: ShelterWizardActions;
  onBack: () => void;
  firstName: string;
}

export interface JoinFormProps {
  actions: ShelterWizardActions;
  onBack: () => void;
}

export interface ShelterWizardProps {
  actions: ShelterWizardActions;
  firstName: string;
}
