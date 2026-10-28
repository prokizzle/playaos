import { describe, it, expect } from 'vitest';
import { SHELTER_TYPE_LABELS, SHELTER_TYPE_OPTIONS } from '../../types/shelter';

describe('shelter types', () => {
  it('exports labels correctly', () => {
    expect(SHELTER_TYPE_LABELS.tent).toBe('Tent');
    expect(SHELTER_TYPE_LABELS.other).toBe('Other');
  });

  it('exports options correctly', () => {
    expect(SHELTER_TYPE_OPTIONS).toBeInstanceOf(Array);
    expect(SHELTER_TYPE_OPTIONS.find(o => o.value === 'tent')?.label).toBe('Tent');
  });
});
