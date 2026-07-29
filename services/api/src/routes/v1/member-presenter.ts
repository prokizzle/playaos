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
  };
}
