# State Machine Contracts Design

**Date:** 2026-02-19
**Status:** Approved

## Overview

Add design-by-contract enforcement to 7 state machines in the codebase using a shared `createStateMachine()` utility. Invalid state transitions become impossible at runtime, and UI components use `canTransition()` to show/hide actions.

## Core Utility — `lib/state-machine.ts`

Generic factory that takes a transition map with optional guard conditions:

```typescript
type TransitionRule<S extends string, Ctx = unknown> =
  | S
  | { to: S; guard: (ctx: Ctx) => boolean };

type TransitionMap<S extends string, Ctx> = Record<S, readonly TransitionRule<S, Ctx>[]>;

interface StateMachine<S extends string, Ctx> {
  canTransition(from: S, to: S, ctx: Ctx): boolean;
  transition(from: S, to: S, ctx: Ctx): S;       // returns `to` or throws
  validNextStates(from: S, ctx: Ctx): readonly S[];
  states: readonly S[];
}

function createStateMachine<S extends string, Ctx = void>(
  name: string,
  transitions: TransitionMap<S, Ctx>,
): StateMachine<S, Ctx>;
```

### Design rules

- `transition()` throws descriptive error: `"[TaskStatus] Cannot transition from 'in_progress' to 'cancelled'"`
- `canTransition()` is the safe check for UI (disable/hide buttons)
- `validNextStates()` powers dropdown/picker options
- `Ctx` defaults to `void` for simple machines
- Guards receive a typed context object
- ~30 lines of implementation

---

## Domain Machines

### 1. Task Status

Fixes the infinite cycle bug where `nextStatus` loops and `blocked`/`cancelled` are unreachable.

```
not_started → [in_progress]
in_progress → [completed, blocked]
blocked     → [in_progress, cancelled]
completed   → []                        // terminal
cancelled   → []                        // terminal
```

**Guard:** `in_progress → completed` requires `ctx.allSubtasksComplete`

**Files:** `lib/state-machines/task-status.ts`, update task UI components

### 2. Application Status

Prevents showing invalid admin action buttons.

```
draft        → [submitted]
submitted    → [under_review]
under_review → [approved, rejected, waitlisted]
waitlisted   → [approved, rejected]
approved     → []                       // terminal
rejected     → [draft]                  // allow resubmission
```

**Guards:**
- `draft → submitted` requires `ctx.isComplete` (all required fields)
- `under_review → approved` requires `ctx.isAdmin`

**Files:** `lib/state-machines/application-status.ts`, admin application views

### 3. Packing Status

Enforces intermediate states instead of allowing direct jumps.

```
not_started → [in_progress]
in_progress → [packed, issue]
issue       → [in_progress]
packed      → []                        // terminal
```

No guards needed.

**Files:** `lib/state-machines/packing-status.ts`, packing list components

### 4. Payment Status

Typed enum with runtime transition enforcement.

```
pending    → [processing]
processing → [completed, failed]
completed  → [refunded]
failed     → [pending]                  // retry
refunded   → []                         // terminal
```

**Files:** `lib/state-machines/payment-status.ts`, payment-related hooks

### 5. Dues Tier Selection

Enforces minimum tier based on transport mode.

```
Any tier → Any tier >= minTier
```

**Guard:** `guard: (ctx) => tierLevel(to) >= tierLevel(ctx.minTier)`

This is a constrained setter rather than a linear state machine.

**Files:** `lib/state-machines/dues-tier.ts`, dues tier selector component

### 6. Dues Wizard Steps

Prevents step-skipping and ensures payment is verified before confirmation.

```
overview       → [tier_selection]
tier_selection → [overview, perks_review]
perks_review   → [tier_selection, payment]
payment        → [perks_review, confirmation]
confirmation   → []
```

**Guards:**
- `overview → tier_selection` requires `ctx.tierSelected`
- `payment → confirmation` requires `ctx.paymentVerified`

**Files:** `lib/state-machines/dues-wizard.ts`, `app/(member)/pay-dues.tsx`

### 7. Payment Type Union

Replace `status: string` with `status: PaymentStatus` union type.

```typescript
type PaymentStatus = 'pending' | 'processing' | 'completed' | 'failed' | 'refunded';
```

This is a type-level fix that pairs with machine #4 for runtime enforcement.

**Files:** `types/` payment-related types, hooks that handle payment status

---

## Implementation Order

1. Core utility (`lib/state-machine.ts`) + tests
2. Task status machine (highest risk — infinite cycle bug)
3. Application status machine
4. Payment status type + machine
5. Dues wizard steps
6. Dues tier selection
7. Packing status

## Testing

Each machine gets unit tests verifying:
- All valid transitions succeed
- All invalid transitions throw
- Guards block when context fails
- `validNextStates()` returns correct options
- Terminal states have no exits
