import { createStateMachine } from '@/lib/state-machine';
import type { PaymentStatus } from '@/types/supabase';

interface PaymentContext {
  isAdmin: boolean;
}

export const paymentStatusMachine = createStateMachine<PaymentStatus, PaymentContext>(
  'PaymentStatus',
  {
    pending: [
      { to: 'paid', guard: (ctx) => ctx.isAdmin },
      'overdue',
      { to: 'cancelled', guard: (ctx) => ctx.isAdmin },
    ],
    overdue: [
      { to: 'paid', guard: (ctx) => ctx.isAdmin },
      { to: 'cancelled', guard: (ctx) => ctx.isAdmin },
    ],
    paid: [],
    cancelled: [{ to: 'pending', guard: (ctx) => ctx.isAdmin }],
  },
);
