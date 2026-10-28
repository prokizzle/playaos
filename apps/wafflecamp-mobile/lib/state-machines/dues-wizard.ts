import { createStateMachine } from '@/lib/state-machine';

export type DuesWizardStep = 'overview' | 'tier_intro' | 'select_tier' | 'payment' | 'confirmation';

interface DuesWizardContext {
  hasPaidBaseDues: boolean;
  tierSelected: boolean;
  paymentVerified: boolean;
}

export const duesWizardMachine = createStateMachine<DuesWizardStep, DuesWizardContext>(
  'DuesWizard',
  {
    overview: ['tier_intro'],
    tier_intro: ['overview', 'select_tier'],
    select_tier: ['tier_intro', { to: 'payment', guard: (ctx) => ctx.tierSelected }],
    payment: ['select_tier', { to: 'confirmation', guard: (ctx) => ctx.paymentVerified }],
    confirmation: [],
  },
);

/** Maps DuesWizardStep to RNUI Wizard step index */
export const WIZARD_STEP_ORDER: readonly DuesWizardStep[] = [
  'overview',
  'tier_intro',
  'select_tier',
  'payment',
  'confirmation',
] as const;

export function stepToIndex(step: DuesWizardStep): number {
  return WIZARD_STEP_ORDER.indexOf(step);
}

export function indexToStep(index: number): DuesWizardStep {
  return WIZARD_STEP_ORDER[index] ?? 'overview';
}
