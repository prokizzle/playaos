import { URLS } from '@/lib/urls';

/** Map notification category -> Expo Router path or web portal URL */
export const CATEGORY_ROUTES: Record<string, string> = {
  application_approved: '/(applicant)/status',
  application_rejected: '/(applicant)/status',
  application_waitlisted: '/(applicant)/status',
  interview_invite: '/(applicant)/status',
  payment_confirmation: '/(member)/payments',
  payment_reminder: '/(member)/payments',
  payment_nudge: '/(member)/payments',
  shift_assignment_notification: '/(member)/index',
  shift_reminder: '/(member)/index',
  chat_group_invitation: '/(member)/index',
  admin_broadcast: '/(member)/index',
  shelter_invitation: '/(member)/shelter',
  new_applicant_notification: `${URLS.adminBase}/admin/applications`,
  interviewer_assigned: `${URLS.adminBase}/admin/applications`,
};
