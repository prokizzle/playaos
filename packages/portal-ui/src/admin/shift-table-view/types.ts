import type { Result } from "@playa-os/portal-infra/errors/result";

export interface Signup {
  id: string;
  user_id?: string;
  member_name: string;
  status: string;
  role?: string;
  force_assigned?: boolean;
  dietary_restrictions?: string[] | null;
}

export interface MemberTag {
  name: string;
  color: string;
}

export interface Shift {
  id: string;
  shift_date: string;
  start_time: string;
  end_time: string;
  max_slots: number;
  shift_type_name: string;
  signups: Signup[];
  notes?: string;
  is_published?: boolean;
}

export type SortField = "date" | "time" | "type" | "filled" | "status";
export type SortDirection = "asc" | "desc";

export interface ShiftRoleOption {
  value: string;
  label: string;
  group: string;
  isLead?: boolean;
}

export interface ShiftTableViewProps {
  shifts: Shift[];
  onRemoveSignup?: (signupId: string) => Promise<{ error?: string; success?: boolean }>;
  onDeleteShift?: (shiftId: string) => Promise<{ error?: string; success?: boolean }>;
  onUpdateShift?: (
    shiftId: string,
    updates: { max_slots?: number; notes?: string; start_time?: string; end_time?: string },
  ) => Promise<{ error?: string; success?: boolean }>;
  onOptimisticRemoveSignup?: (signupId: string) => void;
  onOptimisticRemoveShift?: (shiftId: string) => void;
  onAssignMember?: (
    shiftId: string,
    userId: string,
    options?: { forceAssign?: boolean },
  ) => Promise<Result<{ conflictType?: "availability"; error?: string } | undefined>>;
  onUpdateRole?: (signupId: string, role: string) => Promise<{ error?: string; success?: boolean }>;
  fetchAvailableMembers?: (shiftDate: string) => Promise<{
    members?: Array<{
      id: string;
      name: string;
      email?: string | null;
      arrival_date: string | null;
      departure_date: string | null;
      dietary_restrictions?: string[] | null;
    }>;
    error?: string;
  }>;
  memberTags?: Record<string, MemberTag[]>;
  currentUserId?: string;
  /** Configurable roles from shift_roles table; when provided, used for dropdown and labels. */
  shiftRoles?: ShiftRoleOption[];
  /** An archived event: no delete, remove, role, edit or add-member controls. */
  readOnly?: boolean;
}
