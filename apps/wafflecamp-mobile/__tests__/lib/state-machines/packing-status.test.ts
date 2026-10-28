import { describe, it, expect } from 'vitest';
import {
  packingStatusMachine,
  packingStatusLabel,
  type PackingStatus,
} from '@/lib/state-machines/packing-status';

describe('packingStatusMachine', () => {
  it('allows review → camp_has, have, need', () => {
    expect(packingStatusMachine.validNextStates('review')).toEqual([
      'camp_has',
      'have',
      'need',
    ]);
  });

  it('allows need → have or camp_has', () => {
    expect(packingStatusMachine.validNextStates('need')).toEqual(['have', 'camp_has']);
  });

  it('allows have → packed or need', () => {
    expect(packingStatusMachine.validNextStates('have')).toEqual(['packed', 'need']);
  });

  it('camp_has is terminal', () => {
    expect(packingStatusMachine.validNextStates('camp_has')).toEqual([]);
  });

  it('packed is terminal', () => {
    expect(packingStatusMachine.validNextStates('packed')).toEqual([]);
  });

  it('blocks skipping (review → packed)', () => {
    expect(packingStatusMachine.canTransition('review', 'packed')).toBe(false);
  });

  it('blocks skipping (need → packed)', () => {
    expect(packingStatusMachine.canTransition('need', 'packed')).toBe(false);
  });
});

describe('packingStatusLabel', () => {
  it('returns human-readable labels', () => {
    expect(packingStatusLabel('review')).toBe('Review');
    expect(packingStatusLabel('camp_has')).toBe('Camp Has');
    expect(packingStatusLabel('have')).toBe('Have');
    expect(packingStatusLabel('need')).toBe('Need');
    expect(packingStatusLabel('packed')).toBe('Packed');
  });

  it('falls back to raw status for unknown values', () => {
    expect(packingStatusLabel('unknown' as PackingStatus)).toBe('unknown');
  });
});
