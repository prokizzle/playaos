# Selector And Pure Function Extraction (Wave 1) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Extract high-branch logic into selectors/pure helpers across priority modules to improve testability, reduce UI complexity, and accelerate branch coverage gains.

**Architecture:** Introduce `*.selectors.ts` (or `*.mappers.ts`) modules colocated with high-complexity files. Move deterministic decision logic into exported pure functions, keep side effects in orchestrators/components, and add table-driven tests for each selector to lock behavior before and after refactors.

**Tech Stack:** Next.js App Router, React, TypeScript, Vitest, Testing Library, Supabase service patterns.

---

## Scope Check

This request spans multiple independent subsystems (`member profile UI`, `onboarding shelter wizard`, `webhook processing`, `notification dispatch`). To keep delivery safe and reviewable, this plan is intentionally **Wave 1** only and focuses on four high-ROI slices:

1. `ArrivalDepartureSection` selector extraction
2. `ShelterWizard` selector extraction
3. `Givebutter` webhook pure helper extraction
4. `dispatcher` payload selector extraction

Follow-up plans should handle additional subsystems (e.g. `basic-info-section`, `send-reminders`, additional profile UI panels).

## Target File Map

- Create: `src/app/(portal)/member/profile/components/arrival-departure-section.selectors.ts`
- Modify: `src/app/(portal)/member/profile/components/arrival-departure-section.tsx`
- Test: `src/app/(portal)/member/profile/components/arrival-departure-section.selectors.test.ts`

- Create: `src/app/(portal)/member/onboarding/shelter-wizard.selectors.ts`
- Modify: `src/app/(portal)/member/onboarding/shelter-wizard.tsx`
- Test: `src/app/(portal)/member/onboarding/shelter-wizard.selectors.test.ts`

- Create: `src/lib/webhooks/givebutter.selectors.ts`
- Modify: `src/lib/webhooks/givebutter.ts`
- Test: `src/lib/webhooks/givebutter.selectors.test.ts`

- Create: `src/lib/notifications/dispatcher.selectors.ts`
- Modify: `src/lib/notifications/dispatcher.ts`
- Test: `src/lib/notifications/dispatcher.selectors.test.ts`

---

### Task 1: Extract Arrival/Departure Selectors

**Files:**
- Create: `src/app/(portal)/member/profile/components/arrival-departure-section.selectors.ts`
- Test: `src/app/(portal)/member/profile/components/arrival-departure-section.selectors.test.ts`

- [ ] **Step 1: Write failing selector tests**

```ts
import { describe, expect, it } from "vitest";

import {
  buildTravelValidationInput,
  deriveTransportPanelVisibility,
  shouldShowTravelWarnings,
} from "./arrival-departure-section.selectors";

describe("arrival-departure selectors", () => {
  it("derives travel validation input from form values and event dates", () => {
    const result = buildTravelValidationInput(
      {
        arrival_date: "2026-08-20",
        departure_date: "2026-09-04",
      },
      { burnWeekStart: "2026-08-24", burnWeekEnd: "2026-09-01" },
      true,
      false,
    );

    expect(result).toEqual({
      arrivesInBuildWeek: true,
      departsDuringStrike: true,
      isBuildWeek: true,
      isStrike: false,
    });
  });

  it("returns panel visibility booleans from transport mode selection", () => {
    expect(deriveTransportPanelVisibility("burner_bus", "private_plane")).toEqual({
      arrivalBurnerBus: true,
      arrivalBurnerAir: false,
      arrivalPrivatePlane: false,
      departureBurnerBus: false,
      departureBurnerAir: false,
      departurePrivatePlane: true,
    });
  });

  it("only shows warnings when warnings array is non-empty", () => {
    expect(shouldShowTravelWarnings([])).toBe(false);
    expect(shouldShowTravelWarnings(["warning"])).toBe(true);
  });
});
```

- [ ] **Step 2: Run test to verify failure**

Run: `pnpm test -- "src/app/(portal)/member/profile/components/arrival-departure-section.selectors.test.ts"`
Expected: FAIL with module or export not found.

- [ ] **Step 3: Add minimal selector implementation**

```ts
import type { ProfileFormData } from "../actions";
import type { EventDateRange } from "./arrival-departure-section";

type TravelInput = Pick<ProfileFormData, "arrival_date" | "departure_date">;

export const buildTravelValidationInput = (
  values: TravelInput,
  eventDates: Pick<EventDateRange, "burnWeekStart" | "burnWeekEnd">,
  isBuildWeek: boolean,
  isStrike: boolean,
) => ({
  arrivesInBuildWeek: !!values.arrival_date && values.arrival_date < eventDates.burnWeekStart,
  departsDuringStrike: !!values.departure_date && values.departure_date > eventDates.burnWeekEnd,
  isBuildWeek,
  isStrike,
});

export const deriveTransportPanelVisibility = (
  transportMode: string | null | undefined,
  departureTransportMode: string | null | undefined,
) => ({
  arrivalBurnerBus: transportMode === "burner_bus",
  arrivalBurnerAir: transportMode === "burner_air",
  arrivalPrivatePlane: transportMode === "private_plane",
  departureBurnerBus: departureTransportMode === "burner_bus",
  departureBurnerAir: departureTransportMode === "burner_air",
  departurePrivatePlane: departureTransportMode === "private_plane",
});

export const shouldShowTravelWarnings = (warnings: string[]): boolean => warnings.length > 0;
```

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm test -- "src/app/(portal)/member/profile/components/arrival-departure-section.selectors.test.ts"`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add src/app/(portal)/member/profile/components/arrival-departure-section.selectors.ts src/app/(portal)/member/profile/components/arrival-departure-section.selectors.test.ts
git commit -m "test(selectors): add arrival/departure pure selector coverage"
```

---

### Task 2: Refactor Arrival/Departure Component To Use Selectors

**Files:**
- Modify: `src/app/(portal)/member/profile/components/arrival-departure-section.tsx`
- Test: `src/app/(portal)/member/profile/components/arrival-departure-section.selectors.test.ts`

- [ ] **Step 1: Add failing expectation for selector use path**

```ts
it("computes travel validation input consistently for null dates", () => {
  const result = buildTravelValidationInput(
    { arrival_date: "", departure_date: "" },
    { burnWeekStart: "2026-08-24", burnWeekEnd: "2026-09-01" },
    false,
    false,
  );

  expect(result.arrivesInBuildWeek).toBe(false);
  expect(result.departsDuringStrike).toBe(false);
});
```

- [ ] **Step 2: Run test to verify it fails (if new edge case not handled)**

Run: `pnpm test -- "src/app/(portal)/member/profile/components/arrival-departure-section.selectors.test.ts"`
Expected: FAIL only if helper logic is incomplete. If already passes, continue.

- [ ] **Step 3: Refactor component to consume selectors**

```ts
import {
  buildTravelValidationInput,
  deriveTransportPanelVisibility,
  shouldShowTravelWarnings,
} from "./arrival-departure-section.selectors";

const validationInput = buildTravelValidationInput(
  {
    arrival_date: watchedValues.arrival_date,
    departure_date: watchedValues.departure_date,
  },
  eventDates,
  isBuildWeek ?? false,
  isStrike ?? false,
);
const result = validateTravelDates(validationInput);
const travelWarnings = result.valid ? [] : result.warnings;

const panels = deriveTransportPanelVisibility(transportMode, departureTransportMode);
```

- [ ] **Step 4: Verify component tests/typecheck**

Run: `pnpm test -- "src/app/(portal)/member/profile/components/arrival-departure-section.selectors.test.ts" && pnpm tsc --noEmit`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add src/app/(portal)/member/profile/components/arrival-departure-section.tsx
git commit -m "refactor(profile): use pure selectors for arrival/departure conditions"
```

---

### Task 3: Extract Shelter Wizard Pure Selectors

**Files:**
- Create: `src/app/(portal)/member/onboarding/shelter-wizard.selectors.ts`
- Test: `src/app/(portal)/member/onboarding/shelter-wizard.selectors.test.ts`

- [ ] **Step 1: Write failing tests for mapper/selectors**

```ts
import { describe, expect, it } from "vitest";

import {
  buildRvShelterPayload,
  computeAvailableMateSearchResults,
  deriveShelterWizardView,
} from "./shelter-wizard.selectors";

describe("shelter wizard selectors", () => {
  it("builds rv payload from form state", () => {
    expect(
      buildRvShelterPayload({
        name: "Road House",
        rvLengthFt: 30,
        rvAmperage: 50,
        maxOccupants: 3,
        rvPayerIsSelf: false,
        rvDuesPayerId: "payer-1",
        mateIds: ["m1", "m2"],
        hasSpaceForOthers: true,
        askingPrice: 120,
      }),
    ).toEqual({
      name: "Road House",
      rv_length_ft: 30,
      rv_amperage: 50,
      max_occupants: 3,
      rv_dues_payer_user_id: "payer-1",
      mate_user_ids: ["m1", "m2"],
      hasSpaceForOthers: true,
      askingPrice: 120,
    });
  });

  it("filters mate search results by already selected ids", () => {
    expect(
      computeAvailableMateSearchResults(
        [{ id: "a", name: "A" }, { id: "b", name: "B" }],
        [{ id: "a", name: "A" }],
      ),
    ).toEqual([{ id: "b", name: "B" }]);
  });

  it("derives root view from null path", () => {
    expect(deriveShelterWizardView({ path: null, rvStep: "payer" })).toBe("root");
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm test -- "src/app/(portal)/member/onboarding/shelter-wizard.selectors.test.ts"`
Expected: FAIL with missing module/exports.

- [ ] **Step 3: Implement selectors**

```ts
export const buildRvShelterPayload = (input: {
  name: string;
  rvLengthFt: number;
  rvAmperage: 30 | 50;
  maxOccupants: number;
  rvPayerIsSelf: boolean | null;
  rvDuesPayerId: string | null;
  mateIds: string[];
  hasSpaceForOthers: boolean;
  askingPrice: number | null;
}) => ({
  name: input.name,
  rv_length_ft: input.rvLengthFt,
  rv_amperage: input.rvAmperage,
  max_occupants: input.maxOccupants,
  rv_dues_payer_user_id: input.rvPayerIsSelf ? null : input.rvDuesPayerId,
  mate_user_ids: input.mateIds,
  hasSpaceForOthers: input.hasSpaceForOthers,
  askingPrice: input.hasSpaceForOthers ? input.askingPrice : null,
});

export const computeAvailableMateSearchResults = <
  T extends { id: string },
>(
  results: T[],
  mates: Array<{ id: string }>,
): T[] => results.filter((r) => !mates.some((m) => m.id === r.id));

export const deriveShelterWizardView = (input: {
  path: "tent" | "rv" | "join" | null;
  rvStep: "payer" | "details";
}): "root" | "tent" | "rv-payer" | "rv-details" | "join" => {
  if (input.path === "tent") return "tent";
  if (input.path === "rv") return input.rvStep === "payer" ? "rv-payer" : "rv-details";
  if (input.path === "join") return "join";
  return "root";
};
```

- [ ] **Step 4: Run test to verify pass**

Run: `pnpm test -- "src/app/(portal)/member/onboarding/shelter-wizard.selectors.test.ts"`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add src/app/(portal)/member/onboarding/shelter-wizard.selectors.ts src/app/(portal)/member/onboarding/shelter-wizard.selectors.test.ts
git commit -m "test(onboarding): add shelter wizard selectors and mapper tests"
```

---

### Task 4: Refactor Shelter Wizard Component To Use Selectors

**Files:**
- Modify: `src/app/(portal)/member/onboarding/shelter-wizard.tsx`
- Test: `src/app/(portal)/member/onboarding/shelter-wizard.selectors.test.ts`

- [ ] **Step 1: Add edge-case test for payload mapper**

```ts
it("nulls askingPrice when hasSpaceForOthers is false", () => {
  expect(
    buildRvShelterPayload({
      name: "Road House",
      rvLengthFt: 30,
      rvAmperage: 50,
      maxOccupants: 3,
      rvPayerIsSelf: true,
      rvDuesPayerId: "payer-1",
      mateIds: [],
      hasSpaceForOthers: false,
      askingPrice: 500,
    }).askingPrice,
  ).toBeNull();
});
```

- [ ] **Step 2: Run test to verify pass/fail**

Run: `pnpm test -- "src/app/(portal)/member/onboarding/shelter-wizard.selectors.test.ts"`
Expected: PASS after Task 3 helper is correct.

- [ ] **Step 3: Refactor component usage**

```ts
import {
  buildRvShelterPayload,
  computeAvailableMateSearchResults,
  deriveShelterWizardView,
} from "./shelter-wizard.selectors";

const payload = buildRvShelterPayload({
  name,
  rvLengthFt,
  rvAmperage,
  maxOccupants,
  rvPayerIsSelf,
  rvDuesPayerId: rvDuesPayer?.id ?? null,
  mateIds: mates.map((m) => m.id),
  hasSpaceForOthers,
  askingPrice,
});
```

- [ ] **Step 4: Validate wizard tests and typecheck**

Run: `pnpm test -- "src/app/(portal)/member/onboarding/actions.test.ts" && pnpm tsc --noEmit`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add src/app/(portal)/member/onboarding/shelter-wizard.tsx
git commit -m "refactor(onboarding): route shelter wizard state through pure selectors"
```

---

### Task 5: Extract Givebutter Pure Helpers

**Files:**
- Create: `src/lib/webhooks/givebutter.selectors.ts`
- Test: `src/lib/webhooks/givebutter.selectors.test.ts`
- Modify: `src/lib/webhooks/givebutter.ts`

- [ ] **Step 1: Write failing helper tests**

```ts
import { describe, expect, it } from "vitest";

import { buildPaymentUpsertInput, collectRecipientIds, shouldSkipLineItem } from "./givebutter.selectors";

describe("givebutter selectors", () => {
  it("skips fee-like line items", () => {
    expect(shouldSkipLineItem({ type: "fee", subtype: undefined })).toBe(true);
    expect(shouldSkipLineItem({ type: "item", subtype: "processing_fee" })).toBe(true);
    expect(shouldSkipLineItem({ type: "item", subtype: "ticket" })).toBe(false);
  });

  it("builds payment upsert payload", () => {
    expect(
      buildPaymentUpsertInput({
        payerId: "u1",
        transactionId: "t1",
        amount: 123,
        method: "card",
        status: "succeeded",
        createdAt: "2026-01-01",
      }),
    ).toEqual({
      user_id: "u1",
      givebutter_transaction_id: "t1",
      amount: 123,
      payment_method: "card",
      payment_status: "succeeded",
      payment_date: "2026-01-01",
    });
  });

  it("collects unique recipient ids and includes payer", () => {
    expect(collectRecipientIds([{ user_id: "a" }, { user_id: "a" }, { user_id: null }], "b").sort()).toEqual(["a", "b"]);
  });
});
```

- [ ] **Step 2: Run test to verify failure**

Run: `pnpm test -- "src/lib/webhooks/givebutter.selectors.test.ts"`
Expected: FAIL missing module/exports.

- [ ] **Step 3: Implement helper module and wire minimal imports**

```ts
export const shouldSkipLineItem = (item: { type: string; subtype?: string }): boolean =>
  item.type === "fee" || item.type === "coverage" || item.subtype === "processing_fee";

export const buildPaymentUpsertInput = (input: {
  payerId: string;
  transactionId: string;
  amount: number;
  method: string;
  status: string;
  createdAt: string;
}) => ({
  user_id: input.payerId,
  givebutter_transaction_id: input.transactionId,
  amount: input.amount,
  payment_method: input.method,
  payment_status: input.status,
  payment_date: input.createdAt,
});

export const collectRecipientIds = (
  duesRows: Array<{ user_id: string | null }>,
  payerId: string,
): string[] => {
  const ids = [...new Set(duesRows.map((d) => d.user_id).filter(Boolean))] as string[];
  if (!ids.includes(payerId)) ids.push(payerId);
  return ids;
};
```

- [ ] **Step 4: Refactor `givebutter.ts` call sites**

```ts
if (shouldSkipLineItem(item)) continue;

const paymentUpsert = buildPaymentUpsertInput({
  payerId: payer.id,
  transactionId: payload.data.id,
  amount: payload.data.amount,
  method: payload.data.payment_method,
  status: payload.data.status,
  createdAt: payload.data.created_at,
});
```

- [ ] **Step 5: Run tests and commit**

Run: `pnpm test -- "src/lib/webhooks/givebutter.selectors.test.ts" "src/lib/webhooks/givebutter.test.ts"`
Expected: PASS

```bash
git add src/lib/webhooks/givebutter.selectors.ts src/lib/webhooks/givebutter.selectors.test.ts src/lib/webhooks/givebutter.ts
git commit -m "refactor(webhooks): extract givebutter pure selectors for payment flow"
```

---

### Task 6: Extract Dispatcher Payload Selectors

**Files:**
- Create: `src/lib/notifications/dispatcher.selectors.ts`
- Test: `src/lib/notifications/dispatcher.selectors.test.ts`
- Modify: `src/lib/notifications/dispatcher.ts`

- [ ] **Step 1: Write failing selector tests**

```ts
import { describe, expect, it } from "vitest";

import { getPlatformLabel, shouldSendPaymentNudgePush } from "./dispatcher.selectors";

describe("dispatcher selectors", () => {
  it("maps known platforms and falls back to source value", () => {
    expect(getPlatformLabel("whatsapp")).toBe("WhatsApp");
    expect(getPlatformLabel("matrix")).toBe("matrix");
  });

  it("only sends payment nudge push when push user id exists", () => {
    expect(shouldSendPaymentNudgePush("u1")).toBe(true);
    expect(shouldSendPaymentNudgePush(null)).toBe(false);
  });
});
```

- [ ] **Step 2: Run test to verify failure**

Run: `pnpm test -- "src/lib/notifications/dispatcher.selectors.test.ts"`
Expected: FAIL missing module/exports.

- [ ] **Step 3: Implement selector module**

```ts
export const getPlatformLabel = (platform: string): string => {
  const labels: Record<string, string> = {
    whatsapp: "WhatsApp",
    telegram: "Telegram",
    discord: "Discord",
    signal: "Signal",
  };
  return labels[platform] || platform;
};

export const shouldSendPaymentNudgePush = (pushUserId: string | null | undefined): boolean => !!pushUserId;
```

- [ ] **Step 4: Refactor dispatcher and verify**

Run: `pnpm test -- "src/lib/notifications/dispatcher.selectors.test.ts" "src/lib/notifications/dispatcher.test.ts"`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add src/lib/notifications/dispatcher.selectors.ts src/lib/notifications/dispatcher.selectors.test.ts src/lib/notifications/dispatcher.ts
git commit -m "refactor(notifications): extract dispatcher payload selectors"
```

---

### Task 7: Full Verification, Coverage, Ratchet

**Files:**
- Modify (if needed): `coverage/ratchet.json`

- [ ] **Step 1: Run project checks**

Run:
`pnpm tsc --noEmit && npx biome check src/lib/webhooks/givebutter.ts src/lib/notifications/dispatcher.ts src/app/(portal)/member/onboarding/shelter-wizard.tsx src/app/(portal)/member/profile/components/arrival-departure-section.tsx`

Expected: PASS

- [ ] **Step 2: Run coverage ratchet**

Run: `pnpm test:coverage:ratchet`
Expected: PASS (or note metric deltas and update ratchet only if intentional baseline raise).

- [ ] **Step 3: Commit verification/ratchet updates if changed**

```bash
git add coverage/ratchet.json
git commit -m "chore(coverage): refresh ratchet after selector extraction wave"
```

---

## Self-Review

- **Spec coverage:** This plan covers extraction targets discussed in the current thread (`arrival-departure`, `shelter-wizard`, `givebutter`, `dispatcher`) and leaves independent follow-up areas for later plans.
- **Placeholder scan:** No TBD/TODO placeholders; all tasks include concrete files, code snippets, commands, and expected outcomes.
- **Type consistency:** Shared naming is consistent across tasks (`buildRvShelterPayload`, `deriveShelterWizardView`, `shouldSkipLineItem`, `collectRecipientIds`, `getPlatformLabel`).

Plan complete and saved to `docs/superpowers/plans/2026-04-28-selector-extraction-wave1.md`. Two execution options:

**1. Subagent-Driven (recommended)** - I dispatch a fresh subagent per task, review between tasks, fast iteration

**2. Inline Execution** - Execute tasks in this session using executing-plans, batch execution with checkpoints

Which approach?
