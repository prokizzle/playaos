import { describe, it, expect } from 'vitest';
import { taskStatusMachine, taskTransitionLabel } from '@/lib/state-machines/task-status';

const complete = { allSubtasksComplete: true };
const incomplete = { allSubtasksComplete: false };

describe('taskStatusMachine', () => {
  it('allows open → completed when all subtasks complete', () => {
    expect(taskStatusMachine.canTransition('open', 'completed', complete)).toBe(true);
  });

  it('blocks open → completed when subtasks incomplete', () => {
    expect(taskStatusMachine.canTransition('open', 'completed', incomplete)).toBe(false);
  });

  it('allows open → cancelled', () => {
    expect(taskStatusMachine.canTransition('open', 'cancelled', complete)).toBe(true);
  });

  it('allows cancelled → open (reopen)', () => {
    expect(taskStatusMachine.canTransition('cancelled', 'open', complete)).toBe(true);
  });

  it('completed is terminal (no exits)', () => {
    expect(taskStatusMachine.validNextStates('completed', complete)).toEqual([]);
  });

  it('cancelled can reopen', () => {
    expect(taskStatusMachine.validNextStates('cancelled', complete)).toEqual(['open']);
  });

  it('validNextStates respects guard', () => {
    expect(taskStatusMachine.validNextStates('open', complete)).toEqual(['completed', 'cancelled']);
    expect(taskStatusMachine.validNextStates('open', incomplete)).toEqual(['cancelled']);
  });

  it('throws on invalid transition with descriptive message', () => {
    expect(() => taskStatusMachine.transition('completed', 'open', complete)).toThrow(
      "[TaskStatus] Cannot transition from 'completed' to 'open'",
    );
  });
});

describe('taskTransitionLabel', () => {
  it('returns human-readable labels for known transitions', () => {
    expect(taskTransitionLabel('open', 'completed')).toBe('Complete');
    expect(taskTransitionLabel('open', 'cancelled')).toBe('Cancel');
    expect(taskTransitionLabel('cancelled', 'open')).toBe('Reopen');
  });

  it('falls back to target state for unknown transitions', () => {
    expect(taskTransitionLabel('completed', 'open')).toBe('open');
  });
});
