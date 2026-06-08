/**
 * Shared member status display logic.
 *
 * The DB has many status values (registered, pending, invite_sent, etc.).
 * "approved" and "active" are treated as the same status for display purposes —
 * both render as "Active" with success styling.
 */

/**
 * All profile statuses the admin can manually assign via dropdowns.
 * Note: "approved" is excluded — it maps to the same display label as "active".
 * Legacy "approved" values are still handled by getStatusLabel/getStatusColor/StatusBadge.
 */
export const ASSIGNABLE_STATUSES = ["active", "pending", "registered", "rejected", "inactive"] as const;

/** Human-readable labels for every profile status value in the DB. */
const STATUS_LABELS: Record<string, string> = {
  active: "Active",
  approved: "Active", // consolidated with active
  pending: "Pending",
  registered: "Registered",
  invite_sent: "Vibe Check Invite Sent",
  interview_scheduled: "Vibe Check Scheduled",
  interviewed: "Vibe Check Complete",
  waitlisted: "Waitlisted",
  rejected: "Rejected",
  inactive: "Inactive",
};

/** DaisyUI badge class for each status. */
const STATUS_COLORS: Record<string, string> = {
  active: "badge-success",
  approved: "badge-success",
  pending: "badge-warning",
  registered: "badge-ghost",
  invite_sent: "badge-info",
  interview_scheduled: "badge-info",
  interviewed: "badge-info",
  waitlisted: "badge-warning",
  rejected: "badge-error",
  inactive: "badge-ghost",
};

export function getStatusLabel(status: string): string {
  return STATUS_LABELS[status] ?? status.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

export function getStatusColor(status: string): string {
  return STATUS_COLORS[status] ?? "badge-ghost";
}

/** Human-readable labels for profile roles. */
const ROLE_LABELS: Record<string, string> = {
  super_admin: "Super Admin",
  admin: "Admin",
  member: "Member",
  applicant: "Applicant",
};

/** DaisyUI badge class for each role. */
const ROLE_COLORS: Record<string, string> = {
  super_admin: "badge-error",
  admin: "badge-error",
  member: "badge-primary",
  applicant: "badge-secondary",
};

export function getRoleLabel(role: string): string {
  return ROLE_LABELS[role] ?? role.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

export function getRoleColor(role: string): string {
  return ROLE_COLORS[role] ?? "badge-ghost";
}

/** Renders a status badge with the correct color and human-readable label. */
export function StatusBadge({ status }: { status: string }) {
  return <span className={`badge ${getStatusColor(status)}`}>{getStatusLabel(status)}</span>;
}

/** Renders a role badge with the correct color and human-readable label. */
export function RoleBadge({ role }: { role: string }) {
  return <span className={`badge ${getRoleColor(role)}`}>{getRoleLabel(role)}</span>;
}
