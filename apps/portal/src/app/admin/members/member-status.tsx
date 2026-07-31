/**
 * Shared member status display logic.
 *
 * The DB has many status values (registered, pending, invite_sent, etc.).
 * "approved" and "active" are treated as the same status for display purposes —
 * both render as "Active" with success styling.
 */

import { PROFILE_STATUS } from "@playa-os/portal-data/contracts/profile-status";

import { COMMON_STATUS_COLORS, createStatusColor, createStatusLabel } from "@/lib/status-badge";

/**
 * All profile statuses the admin can manually assign via dropdowns.
 * Note: "approved" is excluded — it maps to the same display label as "active".
 * Legacy "approved" values are still handled by getStatusLabel/getStatusColor/StatusBadge.
 */
export const ASSIGNABLE_STATUSES = [
  PROFILE_STATUS.active,
  PROFILE_STATUS.pending,
  PROFILE_STATUS.registered,
  PROFILE_STATUS.rejected,
  PROFILE_STATUS.inactive,
] as const;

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
  active: COMMON_STATUS_COLORS.active,
  approved: COMMON_STATUS_COLORS.approved,
  pending: COMMON_STATUS_COLORS.pending,
  registered: COMMON_STATUS_COLORS.registered,
  invite_sent: COMMON_STATUS_COLORS.invite_sent,
  interview_scheduled: "badge-info",
  interviewed: "badge-info",
  waitlisted: COMMON_STATUS_COLORS.waitlisted,
  rejected: COMMON_STATUS_COLORS.rejected,
  inactive: COMMON_STATUS_COLORS.inactive,
};

const resolveStatusLabel = createStatusLabel(STATUS_LABELS);
const resolveStatusColor = createStatusColor(STATUS_COLORS);

export function getStatusLabel(status: string): string {
  return resolveStatusLabel(status);
}

export function getStatusColor(status: string): string {
  return resolveStatusColor(status);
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

const resolveRoleLabel = createStatusLabel(ROLE_LABELS);
const resolveRoleColor = createStatusColor(ROLE_COLORS);

export function getRoleLabel(role: string): string {
  return resolveRoleLabel(role);
}

export function getRoleColor(role: string): string {
  return resolveRoleColor(role);
}

/** Renders a status badge with the correct color and human-readable label. */
export function StatusBadge({ status }: { status: string }) {
  return <span className={`badge ${getStatusColor(status)}`}>{getStatusLabel(status)}</span>;
}

/** Renders a role badge with the correct color and human-readable label. */
export function RoleBadge({ role }: { role: string }) {
  return <span className={`badge ${getRoleColor(role)}`}>{getRoleLabel(role)}</span>;
}
