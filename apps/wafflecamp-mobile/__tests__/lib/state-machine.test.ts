import { describe, it, expect } from 'vitest';
import { createStateMachine } from '@/lib/state-machine';

type Light = 'red' | 'yellow' | 'green';

const trafficLight = createStateMachine<Light>('TrafficLight', {
  red: ['green'],
  green: ['yellow'],
  yellow: ['red'],
});

describe('createStateMachine (unguarded)', () => {
  it('allows valid transitions', () => {
    expect(trafficLight.canTransition('red', 'green')).toBe(true);
    expect(trafficLight.transition('red', 'green')).toBe('green');
  });

  it('rejects invalid transitions', () => {
    expect(trafficLight.canTransition('red', 'yellow')).toBe(false);
    expect(() => trafficLight.transition('red', 'yellow')).toThrow(
      "[TrafficLight] Cannot transition from 'red' to 'yellow'",
    );
  });

  it('terminal states have no exits', () => {
    // All states have transitions in this machine, so test via a different machine
    const onOff = createStateMachine<'on' | 'off' | 'broken'>('Switch', {
      on: ['off'],
      off: ['on'],
      broken: [],
    });
    expect(onOff.validNextStates('broken')).toEqual([]);
    expect(onOff.canTransition('broken', 'on')).toBe(false);
  });

  it('validNextStates returns correct options', () => {
    expect(trafficLight.validNextStates('red')).toEqual(['green']);
    expect(trafficLight.validNextStates('green')).toEqual(['yellow']);
  });

  it('states lists all defined states', () => {
    expect(trafficLight.states).toEqual(['red', 'green', 'yellow']);
  });

  it('returns false and empty list for unknown from-state', () => {
    expect(trafficLight.canTransition('unknown' as Light, 'red')).toBe(false);
    expect(trafficLight.validNextStates('unknown' as Light)).toEqual([]);
  });
});

type Status = 'draft' | 'review' | 'approved';
interface ReviewCtx {
  isAdmin: boolean;
}

const reviewMachine = createStateMachine<Status, ReviewCtx>('Review', {
  draft: ['review'],
  review: [{ to: 'approved', guard: (ctx) => ctx.isAdmin }],
  approved: [],
});

describe('createStateMachine (guarded)', () => {
  it('allows transition when guard passes', () => {
    expect(reviewMachine.canTransition('review', 'approved', { isAdmin: true })).toBe(true);
    expect(reviewMachine.transition('review', 'approved', { isAdmin: true })).toBe('approved');
  });

  it('rejects transition when guard fails', () => {
    expect(reviewMachine.canTransition('review', 'approved', { isAdmin: false })).toBe(false);
    expect(() => reviewMachine.transition('review', 'approved', { isAdmin: false })).toThrow(
      "[Review] Cannot transition from 'review' to 'approved'",
    );
  });

  it('validNextStates filters by guard', () => {
    expect(reviewMachine.validNextStates('review', { isAdmin: true })).toEqual(['approved']);
    expect(reviewMachine.validNextStates('review', { isAdmin: false })).toEqual([]);
  });
});
