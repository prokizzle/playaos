# Pattern: Guarded domain transitions

## Description
Represent valid transitions explicitly, with context guards where progress requires a condition.

## When to Use
Working on dues wizard, application status, packing status, payment status, or task status transitions.

## Pattern
Use createStateMachine rather than inventing another set of unchecked state jumps. canTransition returns a predicate, transition throws for a forbidden edge, and validNextStates exposes available guarded destinations. Preserve the relevant context when checking an edge.

## Example
Excerpt from [lib/state-machines/dues-wizard.ts](../../../lib/state-machines/dues-wizard.ts):

```typescript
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
```

## Files Using This Pattern
- [lib/state-machine.ts](../../../lib/state-machine.ts)
- [lib/state-machines/dues-wizard.ts](../../../lib/state-machines/dues-wizard.ts)
- [lib/state-machines/application-status.ts](../../../lib/state-machines/application-status.ts)
- [lib/state-machines/packing-status.ts](../../../lib/state-machines/packing-status.ts)

## Related
- [Decision: Server cache, local state, and offline replay](../../decisions/003-state-cache-and-offline.md)
- [Decision: Checkout and document service boundaries](../../decisions/006-checkout-and-document-services.md)
- [Feature: Dues and payments](../../intent/feature-dues-and-payments.md)

## Status
- **Created:** 2026-10-09 (Phase: Learn)
- **Status:** Active
- **Note:** Examples are verbatim excerpts of the existing source, not new implementations.
