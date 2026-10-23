import type { MemberRow } from "./use-members-query";

export const roleColors: Record<string, string> = {
  admin: "badge-error",
  member: "badge-primary",
  applicant: "badge-secondary",
};

export const statusColors: Record<string, string> = {
  active: "badge-success",
  inactive: "badge-ghost",
  registered: "badge-ghost",
  pending: "badge-warning",
  invite_sent: "badge-info",
  interview_scheduled: "badge-secondary",
  interviewed: "badge-accent",
  waitlisted: "badge-warning",
  rejected: "badge-error",
  // Application-specific statuses (not profile statuses, but shown on application pages)
  approved: "badge-success",
  draft: "badge-ghost",
};

export const statusLabels: Record<string, string> = {
  active: "Member",
  inactive: "Inactive",
  registered: "Application Started",
  pending: "Awaiting Review",
  invite_sent: "Interview Invited",
  interview_scheduled: "Interview Booked",
  interviewed: "Decision Pending",
  waitlisted: "Waitlisted",
  rejected: "Declined",
  // Application-specific statuses (not profile statuses, but shown on application pages)
  approved: "Approved",
  draft: "Draft",
};

/** Get human-readable label for a profile status. Falls back to raw value. */
export function getStatusLabel(status: string): string {
  return statusLabels[status] ?? status;
}

/** Map a MemberRow to the shape MemberActions expects */
export function toActionProps(member: MemberRow) {
  return {
    id: member.id,
    name: member.name,
    email: member.email,
    phone: member.phone,
    role: member.role,
    status: member.status,
    admin_roles: member.adminRoles,
    invited_at: member.invitedAt,
  };
}
