export class AdminMemberError extends Error {
  constructor(
    public code: "validation" | "not_found" | "participation_not_found" | "forbidden" | "conflict",
    message: string,
  ) {
    super(message);
  }
}
export interface AdminPrivilegeProfile {
  role: string | null;
  status?: string | null;
  adminRoles: string[] | null;
  isDeveloper: boolean | null;
}
export function requireFullAdmin(profile: AdminPrivilegeProfile | undefined) {
  if (
    !profile ||
    !["admin", "super_admin"].includes(profile.role ?? "") ||
    !["active", "approved"].includes(profile.status ?? "")
  )
    throw new AdminMemberError("forbidden", "Active admin access required");
}
export function hasSuperCapability(profile: AdminPrivilegeProfile) {
  return profile.isDeveloper === true || profile.adminRoles?.includes("super_admin") === true;
}
export function hasAdminPrivilege(profile: AdminPrivilegeProfile) {
  return (
    ["admin", "super_admin"].includes(profile.role ?? "") ||
    profile.isDeveloper === true ||
    (profile.adminRoles?.length ?? 0) > 0
  );
}
export function authorizeMemberPrivilegeChange(
  actor: AdminPrivilegeProfile,
  target: AdminPrivilegeProfile,
  operation: { action: string; role?: string; adminRoles?: string[] },
) {
  const protectedChange =
    operation.action === "role"
      ? ["admin", "super_admin"].includes(operation.role ?? "") || hasAdminPrivilege(target)
      : operation.action === "admin_roles"
        ? operation.adminRoles?.includes("super_admin") || target.adminRoles?.includes("super_admin")
        : operation.action === "delete" || operation.action === "status"
          ? hasAdminPrivilege(target)
          : false;
  if (protectedChange && !hasSuperCapability(actor))
    throw new AdminMemberError("forbidden", "Only a super admin can grant or remove protected admin access");
}
/** Explicit WAF admin lifecycle; canonical member/payment transitions remain unchanged. */
const transitions: Record<string, readonly string[]> = {
  registered: ["pending", "invite_sent", "active", "waitlisted", "rejected"],
  pending: ["invite_sent", "active", "waitlisted", "rejected"],
  invite_sent: ["invite_sent", "interview_scheduled", "interviewed", "active", "waitlisted", "rejected"],
  interview_scheduled: ["invite_sent", "interviewed", "active", "waitlisted", "rejected"],
  interviewed: ["active", "waitlisted", "rejected"],
  approved: ["active"],
  waitlisted: ["active", "rejected"],
  active: ["inactive"],
  inactive: ["active"],
  rejected: [],
};
export function assertAdminMemberTransition(from: string | null, to: string) {
  if (from !== null && !transitions[from]?.includes(to))
    throw new AdminMemberError("validation", `Invalid profile status transition: ${from} → ${to}`);
}
