import { describe, expect, it } from 'vitest';
import { STATUS_IMAGES, SUBMIT_SUCCESS_IMAGE } from '@/lib/content/status-imagery';

describe('status-imagery', () => {
  it('STATUS_IMAGES has all 9 ApplicationStatus keys', () => {
    const expected = [
      'none',
      'draft',
      'pending',
      'invite_sent',
      'interview_scheduled',
      'interviewed',
      'approved',
      'rejected',
      'waitlisted',
    ];
    for (const key of expected) {
      expect(STATUS_IMAGES).toHaveProperty(key);
      expect(STATUS_IMAGES[key as keyof typeof STATUS_IMAGES]).toBeDefined();
    }
  });
  it('SUBMIT_SUCCESS_IMAGE is the waffle-eyes-cat asset', () => {
    expect(SUBMIT_SUCCESS_IMAGE).toBeDefined();
    expect(SUBMIT_SUCCESS_IMAGE).toBe(STATUS_IMAGES.approved);
  });
});
