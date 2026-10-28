import { describe, it, expect } from 'vitest';
import {
  duesWizardMachine,
  stepToIndex,
  indexToStep,
} from '@/lib/state-machines/dues-wizard';

const ready = { hasPaidBaseDues: false, tierSelected: true, paymentVerified: true };
const noPay = { hasPaidBaseDues: false, tierSelected: true, paymentVerified: false };
const noTier = { hasPaidBaseDues: false, tierSelected: false, paymentVerified: false };
const alreadyPaid = { hasPaidBaseDues: true, tierSelected: false, paymentVerified: false };

describe('duesWizardMachine', () => {
  it('allows overview → tier_intro when dues not paid', () => {
    expect(duesWizardMachine.canTransition('overview', 'tier_intro', ready)).toBe(true);
  });

  it('allows overview → tier_intro when already paid (to allow upgrades/additional payments)', () => {
    expect(duesWizardMachine.canTransition('overview', 'tier_intro', alreadyPaid)).toBe(true);
  });

  it('allows tier_intro ↔ overview', () => {
    expect(duesWizardMachine.canTransition('tier_intro', 'overview', ready)).toBe(true);
    expect(duesWizardMachine.canTransition('tier_intro', 'select_tier', ready)).toBe(true);
  });

  it('allows select_tier → payment when tier is selected', () => {
    expect(duesWizardMachine.canTransition('select_tier', 'payment', ready)).toBe(true);
  });

  it('blocks select_tier → payment when no tier selected', () => {
    expect(duesWizardMachine.canTransition('select_tier', 'payment', noTier)).toBe(false);
  });

  it('allows payment → confirmation when payment verified', () => {
    expect(duesWizardMachine.canTransition('payment', 'confirmation', ready)).toBe(true);
  });

  it('blocks payment → confirmation when payment not verified', () => {
    expect(duesWizardMachine.canTransition('payment', 'confirmation', noPay)).toBe(false);
  });

  it('allows payment → select_tier (back)', () => {
    expect(duesWizardMachine.canTransition('payment', 'select_tier', ready)).toBe(true);
  });

  it('confirmation is terminal', () => {
    expect(duesWizardMachine.validNextStates('confirmation', ready)).toEqual([]);
  });

  it('blocks skipping steps (e.g., overview → payment)', () => {
    expect(duesWizardMachine.canTransition('overview', 'payment', ready)).toBe(false);
    expect(duesWizardMachine.canTransition('overview', 'confirmation', ready)).toBe(false);
  });
});

describe('stepToIndex / indexToStep', () => {
  it('maps steps to correct indices', () => {
    expect(stepToIndex('overview')).toBe(0);
    expect(stepToIndex('tier_intro')).toBe(1);
    expect(stepToIndex('select_tier')).toBe(2);
    expect(stepToIndex('payment')).toBe(3);
    expect(stepToIndex('confirmation')).toBe(4);
  });

  it('round-trips through indexToStep', () => {
    for (let i = 0; i < 5; i++) {
      expect(stepToIndex(indexToStep(i))).toBe(i);
    }
  });

  it('defaults to overview for out-of-range index', () => {
    expect(indexToStep(99)).toBe('overview');
  });
});
