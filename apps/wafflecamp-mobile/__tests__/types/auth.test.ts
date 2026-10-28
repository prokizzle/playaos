import { describe, it, expect } from 'vitest';
import { parseUserRole, parseApplicationStatus } from '@/types/auth';

describe('parseUserRole', () => {
  it('returns admin for "admin"', () => {
    expect(parseUserRole('admin')).toBe('admin');
  });

  it('returns admin for "super_admin"', () => {
    expect(parseUserRole('super_admin')).toBe('admin');
  });

  it('returns admin for case-insensitive "Admin"', () => {
    expect(parseUserRole('Admin')).toBe('admin');
  });

  it('returns member for "member"', () => {
    expect(parseUserRole('member')).toBe('member');
  });

  it('returns applicant for "applicant"', () => {
    expect(parseUserRole('applicant')).toBe('applicant');
  });

  it('returns unknown for undefined', () => {
    expect(parseUserRole(undefined)).toBe('unknown');
  });

  it('returns unknown for null', () => {
    expect(parseUserRole(null)).toBe('unknown');
  });

  it('returns unknown for unrecognized string', () => {
    expect(parseUserRole('viewer')).toBe('unknown');
  });
});

describe('parseApplicationStatus', () => {
  it.each([
    'draft', 'pending', 'invite_sent', 'interview_scheduled',
    'interviewed', 'approved', 'rejected', 'waitlisted',
  ])('returns "%s" for valid status', (status) => {
    expect(parseApplicationStatus(status)).toBe(status);
  });

  it('returns none for undefined', () => {
    expect(parseApplicationStatus(undefined)).toBe('none');
  });

  it('returns none for null', () => {
    expect(parseApplicationStatus(null)).toBe('none');
  });

  it('returns none for unrecognized string', () => {
    expect(parseApplicationStatus('invalid')).toBe('none');
  });
});
