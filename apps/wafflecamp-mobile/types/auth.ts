export type UserRole = 'unknown' | 'applicant' | 'member' | 'admin';

export type ApplicationStatus =
  | 'none'
  | 'draft'
  | 'pending'
  | 'invite_sent'
  | 'interview_scheduled'
  | 'interviewed'
  | 'approved'
  | 'rejected'
  | 'waitlisted';

export function parseUserRole(role: string | undefined | null): UserRole {
  switch (role?.toLowerCase()) {
    case 'admin':
    case 'super_admin':
      return 'admin';
    case 'member':
      return 'member';
    case 'applicant':
      return 'applicant';
    default:
      return 'unknown';
  }
}

export function parseApplicationStatus(status: string | undefined | null): ApplicationStatus {
  switch (status) {
    case 'draft':
    case 'pending':
    case 'invite_sent':
    case 'interview_scheduled':
    case 'interviewed':
    case 'approved':
    case 'rejected':
    case 'waitlisted':
      return status;
    default:
      return 'none';
  }
}
