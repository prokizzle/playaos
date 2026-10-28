export interface GateRequirement {
  id: string;
  label: string;
  status: string;
  actionUrl?: string;
  actionLabel?: string;
}

export interface GateResult {
  gate: string;
  status: string;
  requirements: GateRequirement[];
  message?: string;
}

export interface GatesResponse {
  active: GateResult;
  shift: GateResult;
  shelter: GateResult;
  overallReadiness: number;
}

export type ShelterType = 'bringing_rv' | 'joining_rv' | 'shiftpod' | 'car_camping';

export interface ShelterOption {
  id: string;
  name: string;
  type: string;
  spotsAvailable: number;
}

export type ProfileFieldType =
  | 'profile_name'
  | 'profile_phone'
  | 'profile_emergency'
  | 'profile_arrival'
  | 'profile_departure'
  | 'profile_dietary'
  | 'profile_tshirt';
