import { describe, expect, it } from 'vitest';
import { stepBasicsSchema } from '@/components/applicant/application/step-basics.schema';

describe('stepBasicsSchema', () => {
  it('passes with name + valid phone', () => {
    expect(
      stepBasicsSchema.safeParse({
        firstName: 'Nick',
        lastName: 'Parker',
        phone: '5551234567',
        birthday: '1990-01-15',
      }).success,
    ).toBe(true);
  });

  it('passes with homeCity included', () => {
    expect(
      stepBasicsSchema.safeParse({
        firstName: 'Nick',
        lastName: 'Parker',
        phone: '555 123 4567',
        birthday: '1990-01-15',
        homeCity: 'San Francisco',
      }).success,
    ).toBe(true);
  });

  it('fails on empty firstName', () => {
    expect(
      stepBasicsSchema.safeParse({
        firstName: '',
        lastName: 'Parker',
        phone: '5551234567',
        birthday: '1990-01-15',
      }).success,
    ).toBe(false);
  });

  it('fails on whitespace-only lastName', () => {
    expect(
      stepBasicsSchema.safeParse({
        firstName: 'Nick',
        lastName: '   ',
        phone: '5551234567',
        birthday: '1990-01-15',
      }).success,
    ).toBe(false);
  });

  it('fails on bad phone', () => {
    expect(
      stepBasicsSchema.safeParse({
        firstName: 'Nick',
        lastName: 'Parker',
        phone: 'abc',
        birthday: '1990-01-15',
      }).success,
    ).toBe(false);
  });

  it('rejects punctuation-only input', () => {
    expect(
      stepBasicsSchema.safeParse({
        firstName: 'A',
        lastName: 'B',
        phone: '.......',
        birthday: '1990-01-15',
      }).success,
    ).toBe(false);
  });

  it('fails when birthday is missing', () => {
    expect(
      stepBasicsSchema.safeParse({
        firstName: 'Nick',
        lastName: 'Parker',
        phone: '5551234567',
        birthday: '',
      }).success,
    ).toBe(false);
  });

  it('fails when birthday is not a real date', () => {
    expect(
      stepBasicsSchema.safeParse({
        firstName: 'Nick',
        lastName: 'Parker',
        phone: '5551234567',
        birthday: '1990-02-31',
      }).success,
    ).toBe(false);
  });

  it('fails when birthday is in the future', () => {
    expect(
      stepBasicsSchema.safeParse({
        firstName: 'Nick',
        lastName: 'Parker',
        phone: '5551234567',
        birthday: '2999-01-15',
      }).success,
    ).toBe(false);
  });
});
