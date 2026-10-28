import { describe, it, expect } from 'vitest';
import { paymentStatusMachine } from '@/lib/state-machines/payment-status';

const admin = { isAdmin: true };
const nonAdmin = { isAdmin: false };

describe('paymentStatusMachine', () => {
  it('allows admin to mark pending → paid', () => {
    expect(paymentStatusMachine.canTransition('pending', 'paid', admin)).toBe(true);
  });

  it('blocks non-admin from marking paid', () => {
    expect(paymentStatusMachine.canTransition('pending', 'paid', nonAdmin)).toBe(false);
  });

  it('allows pending → overdue without admin (system transition)', () => {
    expect(paymentStatusMachine.canTransition('pending', 'overdue', nonAdmin)).toBe(true);
  });

  it('allows admin to cancel pending payment', () => {
    expect(paymentStatusMachine.canTransition('pending', 'cancelled', admin)).toBe(true);
  });

  it('blocks non-admin from cancelling', () => {
    expect(paymentStatusMachine.canTransition('pending', 'cancelled', nonAdmin)).toBe(false);
  });

  it('allows overdue → paid (admin)', () => {
    expect(paymentStatusMachine.canTransition('overdue', 'paid', admin)).toBe(true);
  });

  it('allows overdue → cancelled (admin)', () => {
    expect(paymentStatusMachine.canTransition('overdue', 'cancelled', admin)).toBe(true);
  });

  it('paid is terminal', () => {
    expect(paymentStatusMachine.validNextStates('paid', admin)).toEqual([]);
  });

  it('allows admin to reactivate cancelled → pending', () => {
    expect(paymentStatusMachine.canTransition('cancelled', 'pending', admin)).toBe(true);
  });

  it('blocks non-admin from reactivating cancelled', () => {
    expect(paymentStatusMachine.canTransition('cancelled', 'pending', nonAdmin)).toBe(false);
  });

  it('blocks skipping steps (e.g., cancelled → paid)', () => {
    expect(paymentStatusMachine.canTransition('cancelled', 'paid', admin)).toBe(false);
  });

  it('validNextStates filters by admin context', () => {
    expect(paymentStatusMachine.validNextStates('pending', admin)).toEqual([
      'paid',
      'overdue',
      'cancelled',
    ]);
    expect(paymentStatusMachine.validNextStates('pending', nonAdmin)).toEqual(['overdue']);
  });
});
