import { describe, expect, it } from 'vitest';
import { stepReviewSchema } from '@/components/applicant/application/step-review.schema';

describe('stepReviewSchema', () => {
  it('passes with agreesToPrinciples: true', () => {
    expect(stepReviewSchema.safeParse({ agreesToPrinciples: true }).success).toBe(true);
  });

  it('fails when agreesToPrinciples is false', () => {
    expect(stepReviewSchema.safeParse({ agreesToPrinciples: false }).success).toBe(false);
  });

  it('reports the friendly error message when not agreed', () => {
    const result = stepReviewSchema.safeParse({ agreesToPrinciples: false });
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues[0]?.message).toBe('Agree to the 10 Principles to send');
    }
  });

  it('fails when agreesToPrinciples is missing', () => {
    expect(stepReviewSchema.safeParse({}).success).toBe(false);
  });
});
