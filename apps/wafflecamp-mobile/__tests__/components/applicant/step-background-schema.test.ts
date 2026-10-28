import { describe, expect, it } from 'vitest';
import { stepBackgroundSchema } from '@/components/applicant/application/step-background.schema';

describe('stepBackgroundSchema', () => {
  it('passes with both values', () => {
    expect(
      stepBackgroundSchema.safeParse({ howHeard: 'friend', burningManBefore: 'yes' }).success,
    ).toBe(true);
  });

  it('fails on empty howHeard', () => {
    expect(
      stepBackgroundSchema.safeParse({ howHeard: '', burningManBefore: 'yes' }).success,
    ).toBe(false);
  });

  it('fails on out-of-set burningManBefore', () => {
    expect(
      stepBackgroundSchema.safeParse({ howHeard: 'friend', burningManBefore: 'maybe' }).success,
    ).toBe(false);
  });

  it('fails on out-of-set howHeard', () => {
    expect(
      stepBackgroundSchema.safeParse({ howHeard: 'tv_ad', burningManBefore: 'no' }).success,
    ).toBe(false);
  });
});
