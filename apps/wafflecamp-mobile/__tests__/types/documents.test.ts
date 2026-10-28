import { describe, it, expect } from 'vitest';
import { requiresSignature } from '@/types/documents';

describe('requiresSignature', () => {
  it('returns true for agreement', () => {
    expect(requiresSignature('agreement')).toBe(true);
  });

  it('returns true for waiver', () => {
    expect(requiresSignature('waiver')).toBe(true);
  });

  it('returns true for form', () => {
    expect(requiresSignature('form')).toBe(true);
  });

  it('returns false for policy', () => {
    expect(requiresSignature('policy')).toBe(false);
  });

  it('returns false for reference', () => {
    expect(requiresSignature('reference')).toBe(false);
  });

  it('returns false for other', () => {
    expect(requiresSignature('other')).toBe(false);
  });
});
