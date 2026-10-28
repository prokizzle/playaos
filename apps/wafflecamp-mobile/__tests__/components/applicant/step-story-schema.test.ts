import { describe, expect, it } from 'vitest';
import { stepStorySchema } from '@/components/applicant/application/step-story.schema';

describe('stepStorySchema', () => {
  it('passes with 50+ chars', () => {
    expect(stepStorySchema.safeParse({ aboutYourself: 'a'.repeat(50) }).success).toBe(true);
  });

  it('fails under 50 chars', () => {
    expect(stepStorySchema.safeParse({ aboutYourself: 'a'.repeat(49) }).success).toBe(false);
  });

  it('trims whitespace', () => {
    expect(
      stepStorySchema.safeParse({ aboutYourself: `   ${'a'.repeat(50)}   ` }).success,
    ).toBe(true);
  });
});
