export type ShelterType =
  | 'tent'
  | 'rv'
  | 'trailer'
  | 'hexayurt'
  | 'shiftpod'
  | 'car'
  | 'truck'
  | 'van'
  | 'other';

/**
 * Shelter types requiring L/W/H dimensions.
 * Mirrors DIMENSIONED_SHELTER_TYPES in waffles-admin-app/src/lib/contracts/shelters.ts —
 * keep both lists in sync or shelter creation fails server-side.
 */
export const DIMENSIONED_SHELTER_TYPES: ShelterType[] = [
  'shiftpod',
  'tent',
  'hexayurt',
  'car',
  'truck',
  'van',
];

/** Shelter types requiring RV specs (amperage). Mirrors RV_SHELTER_TYPES in the admin contract. */
export const RV_SHELTER_TYPES: ShelterType[] = ['rv', 'trailer'];

/** Generic shelter dimension constraints, in feet. */
export const SHELTER_DIMENSION_CONSTRAINTS = { min: 1, max: 100 } as const;

/** RV length constraints, in feet. */
export const RV_LENGTH_CONSTRAINTS = { min: 10, max: 50 } as const;

/** The only amperages the camp supports. */
export const VALID_RV_AMPERAGES = [30, 50] as const;

/** Occupancy constraints enforced by the admin contract. */
export const OCCUPANCY_CONSTRAINTS = { min: 1, max: 20 } as const;

export function isDimensionedType(type: ShelterType): boolean {
  return DIMENSIONED_SHELTER_TYPES.includes(type);
}

export function isRvType(type: ShelterType): boolean {
  return RV_SHELTER_TYPES.includes(type);
}

export interface ShelterListItem {
  id: string;
  name?: string;
  shelterType: ShelterType;
  maxOccupants: number;
  currentOccupants: number;
  isOwner: boolean;
}

export interface ShelterDetail {
  id: string;
  name?: string;
  shelterType: ShelterType;
  maxOccupants: number;
}

export interface MyAssignment {
  assignmentId: string;
  shelterId: string;
  isOwner: boolean;
  status: 'confirmed' | 'invited' | 'pending';
  shelter: ShelterDetail;
}

export interface ShelterResponse {
  shelters: ShelterListItem[];
  myAssignments: MyAssignment[];
}

export interface CreateShelterRequest {
  shelterType: ShelterType;
  name?: string;
  maxOccupants: number;
  rvLengthFt?: number;
  rvAmperage?: number;
  shelterLengthFt?: number;
  shelterWidthFt?: number;
  shelterHeightFt?: number;
  needsPower?: boolean;
  needsPumping?: boolean;
  shelterDescription?: string;
}

export interface CreateShelterResponse {
  shelterId: string;
}

export interface InviteToShelterRequest {
  shelterId: string;
  inviteeUserId: string;
}

export interface JoinShelterRequest {
  shelterId: string;
}

export interface LeaveShelterRequest {
  assignmentId: string;
}

export interface RespondToInviteRequest {
  assignmentId: string;
  accept: boolean;
}

export interface GenerateNameRequest {
  shelterType: ShelterType;
  firstName: string;
}

export interface GenerateNameResponse {
  name: string;
}

export const SHELTER_TYPE_LABELS: Record<ShelterType, string> = {
  tent: 'Tent',
  rv: 'RV',
  trailer: 'Trailer',
  hexayurt: 'Hexayurt',
  shiftpod: 'Shiftpod',
  car: 'Car',
  truck: 'Truck',
  van: 'Van',
  other: 'Other',
};

export const SHELTER_TYPE_OPTIONS: { value: ShelterType; label: string }[] = [
  { value: 'tent', label: 'Tent' },
  { value: 'rv', label: 'RV' },
  { value: 'trailer', label: 'Trailer' },
  { value: 'hexayurt', label: 'Hexayurt' },
  { value: 'shiftpod', label: 'Shiftpod' },
  { value: 'car', label: 'Car' },
  { value: 'truck', label: 'Truck' },
  { value: 'van', label: 'Van' },
  { value: 'other', label: 'Other' },
];
