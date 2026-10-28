import { createStateMachine } from '@/lib/state-machine';
import type { ApplicationStatus } from '@/types/auth';

interface ApplicationContext {
  isComplete: boolean;
  isAdmin: boolean;
}

export const applicationStatusMachine = createStateMachine<
  Exclude<ApplicationStatus, 'none'>,
  ApplicationContext
>('ApplicationStatus', {
  draft: [{ to: 'pending', guard: (ctx) => ctx.isComplete }],
  pending: ['invite_sent'],
  invite_sent: ['interview_scheduled'],
  interview_scheduled: ['interviewed'],
  interviewed: [
    { to: 'approved', guard: (ctx) => ctx.isAdmin },
    { to: 'rejected', guard: (ctx) => ctx.isAdmin },
    { to: 'waitlisted', guard: (ctx) => ctx.isAdmin },
  ],
  waitlisted: [
    { to: 'approved', guard: (ctx) => ctx.isAdmin },
    { to: 'rejected', guard: (ctx) => ctx.isAdmin },
  ],
  approved: [],
  rejected: ['draft'],
});

/** Maps a machine transition to the admin action type used by the API */
export type AdminActionForTransition =
  | 'approve'
  | 'reject'
  | 'waitlist'
  | 'send_interview_invite'
  | 'mark_interviewed';

const transitionToAction: Partial<Record<string, AdminActionForTransition>> = {
  'pending→invite_sent': 'send_interview_invite',
  'invite_sent→interview_scheduled': 'send_interview_invite',
  'interview_scheduled→interviewed': 'mark_interviewed',
  'interviewed→approved': 'approve',
  'interviewed→rejected': 'reject',
  'interviewed→waitlisted': 'waitlist',
  'waitlisted→approved': 'approve',
  'waitlisted→rejected': 'reject',
};

export function getActionForTransition(
  from: Exclude<ApplicationStatus, 'none'>,
  to: Exclude<ApplicationStatus, 'none'>,
): AdminActionForTransition | undefined {
  return transitionToAction[`${from}→${to}`];
}
