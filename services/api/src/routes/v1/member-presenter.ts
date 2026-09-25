import { normalizeAdminRoles } from "@playa-os/auth";

export interface MemberPresenterSource {
  id: string;
  firstName: string;
  lastName: string;
  name: string | null;
  email: string | null;
  phone?: string | null;
  role: string | null;
  status: string | null;
  orgId: string;
  createdAt: string | null;
  bio?: string | null;
  playaName?: string | null;
  socialMedia?: unknown;
  showSocialsInDirectory?: boolean | null;
  profilePhotoPath?: string | null;
  emergencyContactName?: string | null;
  emergencyContactRelationship?: string | null;
  emergencyContactPhone?: string | null;
  yearJoined?: number | null;
  /** Camp admin sub-roles (PLA-1189). Full member only; normalized before output. */
  adminRoles?: unknown;
  /** Developer flag grants admin surfaces without an admin role (PLA-1189). Full member only. */
  isDeveloper?: boolean | null;
}

export function presentMemberSummary(member: MemberPresenterSource) {
  return {
    id: member.id,
    firstName: member.firstName,
    lastName: member.lastName,
    name: member.name,
    email: member.email,
    role: member.role,
    status: member.status,
    orgId: member.orgId,
    createdAt: member.createdAt,
    bio: member.bio,
    playaName: member.playaName,
    socialMedia: member.showSocialsInDirectory ? (member.socialMedia as Record<string, unknown> | null) : null,
    showSocialsInDirectory: member.showSocialsInDirectory ?? undefined,
    profilePhotoPath: member.profilePhotoPath,
    yearJoined: member.yearJoined,
  };
}

export function presentMember(member: MemberPresenterSource) {
  return {
    ...presentMemberSummary(member),
    phone: member.phone,
    emergencyContactName: member.emergencyContactName,
    emergencyContactRelationship: member.emergencyContactRelationship,
    emergencyContactPhone: member.emergencyContactPhone,
    adminRoles: normalizeAdminRoles(member.adminRoles),
    isDeveloper: member.isDeveloper ?? null,
  };
}
