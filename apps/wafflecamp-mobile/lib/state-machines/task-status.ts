import { createStateMachine } from '@/lib/state-machine';
import type { TaskStatus } from '@/types/supabase';

interface TaskContext {
  allSubtasksComplete: boolean;
}

export const taskStatusMachine = createStateMachine<TaskStatus, TaskContext>('TaskStatus', {
  open: [{ to: 'completed', guard: (ctx: TaskContext) => ctx.allSubtasksComplete }, 'cancelled'],
  completed: [],
  cancelled: ['open'],
});

/** Human-readable label for a status transition action */
export function taskTransitionLabel(from: TaskStatus, to: TaskStatus): string {
  const labels: Partial<Record<`${TaskStatus}→${TaskStatus}`, string>> = {
    'open→completed': 'Complete',
    'open→cancelled': 'Cancel',
    'cancelled→open': 'Reopen',
  };
  return labels[`${from}→${to}`] ?? to;
}
