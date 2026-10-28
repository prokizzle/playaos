import { describe, expect, it } from 'vitest';
import { stepCampSchema } from '@/components/applicant/application/step-camp.schema';

describe('stepCampSchema', () => {
  it('passes with required enums', () => {
    expect(
      stepCampSchema.safeParse({ shelterType: 'joining_rv', ticketStatus: 'have_ticket' }).success,
    ).toBe(true);
  });

  it('passes with optional shelterMates', () => {
    expect(
      stepCampSchema.safeParse({
        shelterType: 'shiftpod_tent',
        ticketStatus: 'looking',
        shelterMates: 'Alice + Bob',
      }).success,
    ).toBe(true);
  });

  it('fails on missing shelterType', () => {
    expect(
      stepCampSchema.safeParse({ shelterType: '', ticketStatus: 'have_ticket' }).success,
    ).toBe(false);
  });

  it('fails on missing ticketStatus', () => {
    expect(
      stepCampSchema.safeParse({ shelterType: 'joining_rv', ticketStatus: '' }).success,
    ).toBe(false);
  });

  it('fails on out-of-set shelterType', () => {
    expect(
      stepCampSchema.safeParse({ shelterType: 'igloo', ticketStatus: 'have_ticket' }).success,
    ).toBe(false);
  });

  it('fails on out-of-set ticketStatus', () => {
    expect(
      stepCampSchema.safeParse({ shelterType: 'joining_rv', ticketStatus: 'maybe' }).success,
    ).toBe(false);
  });
});
