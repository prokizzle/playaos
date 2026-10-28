import { describe, it, expect } from 'vitest';
import {
  applicationStatusMachine,
  getActionForTransition,
} from '@/lib/state-machines/application-status';

const admin = { isComplete: true, isAdmin: true };
const nonAdmin = { isComplete: true, isAdmin: false };
const incomplete = { isComplete: false, isAdmin: false };

describe('applicationStatusMachine', () => {
  it('allows draft → pending when complete', () => {
    expect(applicationStatusMachine.canTransition('draft', 'pending', admin)).toBe(true);
  });

  it('blocks draft → pending when incomplete', () => {
    expect(applicationStatusMachine.canTransition('draft', 'pending', incomplete)).toBe(false);
  });

  it('follows the interview pipeline', () => {
    expect(applicationStatusMachine.canTransition('pending', 'invite_sent', admin)).toBe(true);
    expect(applicationStatusMachine.canTransition('invite_sent', 'interview_scheduled', admin)).toBe(true);
    expect(applicationStatusMachine.canTransition('interview_scheduled', 'interviewed', admin)).toBe(true);
  });

  it('allows admin decisions after interview', () => {
    expect(applicationStatusMachine.canTransition('interviewed', 'approved', admin)).toBe(true);
    expect(applicationStatusMachine.canTransition('interviewed', 'rejected', admin)).toBe(true);
    expect(applicationStatusMachine.canTransition('interviewed', 'waitlisted', admin)).toBe(true);
  });

  it('blocks non-admin from making decisions', () => {
    expect(applicationStatusMachine.canTransition('interviewed', 'approved', nonAdmin)).toBe(false);
    expect(applicationStatusMachine.canTransition('interviewed', 'rejected', nonAdmin)).toBe(false);
  });

  it('allows waitlisted → approved or rejected', () => {
    expect(applicationStatusMachine.canTransition('waitlisted', 'approved', admin)).toBe(true);
    expect(applicationStatusMachine.canTransition('waitlisted', 'rejected', admin)).toBe(true);
  });

  it('approved is terminal', () => {
    expect(applicationStatusMachine.validNextStates('approved', admin)).toEqual([]);
  });

  it('rejected allows resubmission to draft', () => {
    expect(applicationStatusMachine.canTransition('rejected', 'draft', admin)).toBe(true);
  });

  it('blocks skipping steps (e.g., draft → approved)', () => {
    expect(applicationStatusMachine.canTransition('draft', 'approved', admin)).toBe(false);
    expect(applicationStatusMachine.canTransition('pending', 'approved', admin)).toBe(false);
  });
});

describe('getActionForTransition', () => {
  it('maps status transitions to admin action types', () => {
    expect(getActionForTransition('interviewed', 'approved')).toBe('approve');
    expect(getActionForTransition('interviewed', 'rejected')).toBe('reject');
    expect(getActionForTransition('interviewed', 'waitlisted')).toBe('waitlist');
    expect(getActionForTransition('pending', 'invite_sent')).toBe('send_interview_invite');
    expect(getActionForTransition('interview_scheduled', 'interviewed')).toBe('mark_interviewed');
  });

  it('returns undefined for non-action transitions', () => {
    expect(getActionForTransition('rejected', 'draft')).toBeUndefined();
  });
});
