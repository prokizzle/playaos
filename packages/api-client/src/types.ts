// Types mirror the OpenAPI schemas defined in services/api/src/routes/v1/

export interface Member {
  id: string;
  firstName: string;
  lastName: string;
  name: string | null;
  email: string;
  role: string | null;
  status: string | null;
  orgId: string;
  createdAt: string | null;
}

export interface Application {
  id: string;
  userId: string;
  orgId: string;
  status: string | null;
  year: number;
  createdAt: string | null;
  updatedAt: string | null;
}

export interface DuesStatus {
  userId: string | null;
  year: number | null;
  paymentStatus: string | null;
  amountOwed: string | null;
  amountPaid: string | null;
  balance: string | null;
}

export interface ShiftSignup {
  id: string;
  userId: string;
  status: string | null;
  role: string | null;
}

export interface ShiftType {
  id: string;
  name: string;
  description: string | null;
}

export interface Shift {
  id: string;
  orgId: string;
  shiftDate: string;
  year: number;
  startTime: string | null;
  endTime: string | null;
  maxSlots: number | null;
  isPublished: boolean | null;
  shiftType: ShiftType | null;
  shiftSignups: ShiftSignup[];
}

export interface OrgConfig {
  id: string;
  name: string;
  slug: string;
  preset: string | null;
  customDomain: string | null;
  settings: Record<string, unknown> | null;
  features: Record<string, unknown> | null;
  plan: string | null;
  logoUrl: string | null;
}

export type ApplicationStatus =
  | "draft"
  | "pending"
  | "invite_sent"
  | "interview_scheduled"
  | "interviewed"
  | "approved"
  | "waitlisted"
  | "rejected";

export type MemberRole = "member" | "admin" | "applicant" | "super_admin";

export interface PaymentPageResponse {
  provider: "givebutter" | "crowded";
  url: string;
  modalSupported: boolean;
}
