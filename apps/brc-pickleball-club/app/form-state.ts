export interface InterestFormState {
  status: "idle" | "success" | "error";
  message: string;
  errors?: Record<string, string>;
  applicationId?: string;
  year?: number;
  replayed?: boolean;
  delivery?: "attempted" | "unknown";
}
export const initialInterestState: InterestFormState = { status: "idle", message: "" };

export interface InterestDraft {
  name: string;
  email: string;
  city: string;
  burnYears: string;
  skill: string;
  housing: string;
  bikeInterest: boolean;
  principlesConsent: boolean;
  playaName: string;
  phone: string;
  contribution: string;
  notes: string;
}
export const initialInterestDraft: InterestDraft = {
  name: "",
  email: "",
  city: "",
  burnYears: "",
  skill: "",
  housing: "",
  bikeInterest: false,
  principlesConsent: false,
  playaName: "",
  phone: "",
  contribution: "",
  notes: "",
};
