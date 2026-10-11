import { normalizeAdminRoles } from "@playa-os/auth";
import { toStringMap } from "@playa-os/db";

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
  burningManBefore?: boolean | null;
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
  /** 747 alumni flag — display-safe, shown on the camp directory (PLA-1189). */
  is747Alumni?: boolean | null;
  /** ISO timestamp; set when the member was invited (admin list, PLA-1312). */
  invitedAt?: string | null;
}

/**
 * Per-member context the list/directory needs that a `profiles` row does not
 * carry, resolved in one batch per page by `getMemberListEnrichment` (PLA-1312).
 */
export interface MemberEnrichment {
  yearsAttended?: number[];
  attendanceResponse?: string | null;
  shelterWizardDone?: boolean | null;
  shelterAssignmentStatus?: "confirmed" | "pending" | null;
}

export function presentMemberSummary(member: MemberPresenterSource, enrichment: MemberEnrichment = {}) {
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
    socialMedia: member.showSocialsInDirectory ? toStringMap(member.socialMedia) : null,
    showSocialsInDirectory: member.showSocialsInDirectory ?? undefined,
    profilePhotoPath: member.profilePhotoPath,
    yearJoined: member.yearJoined,
    directoryNameDisplay: member.directoryNameDisplay,
    is747Alumni: member.is747Alumni ?? false,
    yearsAttended: enrichment.yearsAttended ?? [],
    attendanceResponse: enrichment.attendanceResponse ?? null,
  };
}

/**
 * Admin projection of the list/directory summary (PLA-1312). The camp's admin
 * members table shows contact + attendance/shelter state that the member-facing
 * directory summary deliberately omits; the route applies this only when the
 * caller is an admin. `phone` is PII, so it stays out of the public summary.
 */
export function presentMemberSummaryForAdmin(member: MemberPresenterSource, enrichment: MemberEnrichment = {}) {
  return {
    ...presentMemberSummary(member, enrichment),
    phone: member.phone,
    adminRoles: normalizeAdminRoles(member.adminRoles),
    invitedAt: member.invitedAt ?? null,
    shelterWizardDone: enrichment.shelterWizardDone ?? null,
    shelterAssignmentStatus: enrichment.shelterAssignmentStatus ?? null,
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
    burningManBefore: member.burningManBefore ?? null,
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

/** Directory projection stays identical for member/admin callers and omits private contacts. */
export function presentDirectoryMember(member: MemberPresenterSource, enrichment: MemberEnrichment = {}) {
  return {
    id: member.id,
    name: member.name,
    playaName: member.playaName ?? null,
    directoryNameDisplay: member.directoryNameDisplay ?? null,
    profilePhotoPath: member.profilePhotoPath ?? null,
    homeCity: member.homeCity ?? null,
    role: member.role,
    bio: member.bio ?? null,
    yearJoined: member.yearJoined ?? null,
    is747Alumni: member.is747Alumni ?? false,
    showSocialsInDirectory: member.showSocialsInDirectory === true,
    socialMedia: member.showSocialsInDirectory === true ? toStringMap(member.socialMedia) : null,
    yearsAttended: enrichment.yearsAttended ?? [],
    attendanceResponse: enrichment.attendanceResponse ?? null,
  };
}
