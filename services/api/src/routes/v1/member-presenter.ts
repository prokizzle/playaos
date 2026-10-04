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
  // Admin-only editable profile fields (PLA-1312). Returned only to an admin
  // caller; none are credentials — see presentMemberForAdmin.
  referredByUserId?: string | null;
  birthday?: string | null;
  dietaryRestrictions?: string[] | null;
  otherAllergies?: string | null;
  hasEpipen?: boolean | null;
  tshirtSize?: string | null;
  teamInterests?: string[] | null;
  homeCity?: string | null;
  directoryNameDisplay?: string | null;
  isTestAccount?: boolean | null;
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

/**
 * Admin projection of `GET /members/{id}` (PLA-1312).
 *
 * The camp's admin member editor edits the whole profile row, so an admin caller
 * gets the editable fields the curated member shape omits. Deliberately **not**
 * included: `calendarFeedToken`, `referralCode`, Expo push tokens and the
 * notification-preference blobs — response fields with no editor use are a leak
 * surface, and a member caller never reaches this projection anyway.
 */
export function presentMemberForAdmin(member: MemberPresenterSource) {
  return {
    ...presentMember(member),
    referredByUserId: member.referredByUserId ?? null,
    birthday: member.birthday ?? null,
    dietaryRestrictions: member.dietaryRestrictions ?? null,
    otherAllergies: member.otherAllergies ?? null,
    hasEpipen: member.hasEpipen ?? null,
    tshirtSize: member.tshirtSize ?? null,
    teamInterests: member.teamInterests ?? null,
    homeCity: member.homeCity ?? null,
    directoryNameDisplay: member.directoryNameDisplay ?? null,
    isTestAccount: member.isTestAccount ?? false,
  };
}
