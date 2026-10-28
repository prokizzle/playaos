export interface ShiftType {
  id: string;
  name: string;
  description?: string;
}

export interface ShiftItem {
  id: string;
  date: string;
  startTime: string;
  endTime: string;
  type?: ShiftType;
  currentSignups?: number;
  maxSlots?: number;
  isFull?: boolean;
  isSignedUp?: boolean;
  isEligible?: boolean;
  signupId?: string;
  signupStatus?: string;
}

export interface ShiftProfile {
  arrivalDate?: string;
  departureDate?: string;
  status?: string;
}

export interface ShiftsResponse {
  shifts: ShiftItem[];
  profile?: ShiftProfile;
}
