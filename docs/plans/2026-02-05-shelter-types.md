# Add Car, Truck, and Other Shelter Types — Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Add `car` and `truck` as distinct shelter types, unhide `other` with a required description field, and split `car_truck` in the application form.

**Architecture:** Extend the existing shelter type enum at three layers — database CHECK constraint, contract layer constants/validation, and UI components. The application form's `car_truck` value splits into two distinct options. A new `shelter_description` column supports the `other` type's required description.

**Tech Stack:** PostgreSQL (Supabase migration), TypeScript contracts with Vitest tests, React components (DaisyUI + react-hook-form)

**Design Decisions (from approved spec):**

| Decision | Choice |
|----------|--------|
| Granularity | Separate `car` + `truck` (different map footprints) |
| Shared occupancy | Allowed, default to 1 |
| "Other" behavior | Visible with required description text field |
| Power hookups | No power for car or truck |
| Application form | Split `car_truck` into `car` and `truck` |
| Data migration | Existing `car_truck` app values → `car` |

---

## Task 1: Database Migration

**Files:**
- Create: `supabase/migrations/00090_add_car_truck_shelter_types.sql`

**Step 1: Write the migration**

```sql
-- Add car and truck shelter types, add shelter_description column
-- Existing constraint name comes from table creation in 00008

-- 1. Drop and recreate CHECK constraint on shelters.shelter_type
ALTER TABLE shelters DROP CONSTRAINT IF EXISTS shelters_shelter_type_check;
ALTER TABLE shelters ADD CONSTRAINT shelters_shelter_type_check
  CHECK (shelter_type IN ('rv', 'shiftpod', 'tent', 'hexayurt', 'other', 'car', 'truck'));

-- 2. Add shelter_description column (for "other" type)
ALTER TABLE shelters ADD COLUMN IF NOT EXISTS shelter_description TEXT;
COMMENT ON COLUMN shelters.shelter_description IS 'Required description when shelter_type is other';

-- 3. Data migration: convert existing car_truck application values to car
UPDATE applications SET shelter_type = 'car' WHERE shelter_type = 'car_truck';

-- 4. Update applications comment to reflect new values
COMMENT ON COLUMN applications.shelter_type IS 'Shelter type: joining_rv, bringing_rv, shiftpod_tent, car, truck, unsure';
```

**Step 2: Run the migration locally**

Run: `npx supabase db reset`
Expected: Migration applies successfully, tables updated

**Step 3: Commit**

```bash
git add supabase/migrations/00090_add_car_truck_shelter_types.sql
git commit -m "feat(db): add car/truck shelter types and shelter_description column"
```

---

## Task 2: Contract Layer — Add Types

**Files:**
- Modify: `src/lib/contracts/shelters.ts:24` (SHELTER_TYPES)
- Test: `src/lib/contracts/shelters.test.ts:75-80` (isRvType negative cases)

**Step 1: Write the failing test — car and truck are not RV types**

Add to `shelters.test.ts` inside the `isRvType > returns false for non-rv types` test (line 75):

```typescript
expect(isRvType("car")).toBe(false);
expect(isRvType("truck")).toBe(false);
```

**Step 2: Run test to verify it fails**

Run: `pnpm test -- src/lib/contracts/shelters.test.ts`
Expected: TypeScript error — `"car"` is not assignable to `ShelterType`

**Step 3: Update SHELTER_TYPES constant**

In `shelters.ts` line 24, change:
```typescript
export const SHELTER_TYPES = ["rv", "shiftpod", "tent", "hexayurt", "other"] as const;
```
to:
```typescript
export const SHELTER_TYPES = ["rv", "shiftpod", "tent", "hexayurt", "other", "car", "truck"] as const;
```

**Step 4: Run test to verify it passes**

Run: `pnpm test -- src/lib/contracts/shelters.test.ts`
Expected: PASS — but `calculateShelterStatistics` will have a TypeScript error (by_type missing car/truck). Fix in next task.

**Step 5: Commit**

```bash
git add src/lib/contracts/shelters.ts src/lib/contracts/shelters.test.ts
git commit -m "feat(contracts): add car and truck to SHELTER_TYPES"
```

---

## Task 3: Contract Layer — Statistics (fix TypeScript)

**Files:**
- Modify: `src/lib/contracts/shelters.ts:540` (calculateShelterStatistics by_type init)
- Modify: `src/lib/contracts/shelters.test.ts:579-587` (counts by type test)

**Step 1: Write the failing test — car and truck count as 0**

In `shelters.test.ts`, update the `counts by type correctly` test (line 579) to also assert:

```typescript
expect(stats.by_type.car).toBe(0);
expect(stats.by_type.truck).toBe(0);
```

**Step 2: Run test to verify it fails**

Run: `pnpm test -- src/lib/contracts/shelters.test.ts`
Expected: TypeScript error — `by_type` initializer missing `car` and `truck` keys

**Step 3: Update by_type initializer**

In `shelters.ts` line 540, change:
```typescript
by_type: { rv: 0, shiftpod: 0, tent: 0, hexayurt: 0, other: 0 },
```
to:
```typescript
by_type: { rv: 0, shiftpod: 0, tent: 0, hexayurt: 0, other: 0, car: 0, truck: 0 },
```

**Step 4: Run test to verify it passes**

Run: `pnpm test -- src/lib/contracts/shelters.test.ts`
Expected: ALL PASS

**Step 5: Commit**

```bash
git add src/lib/contracts/shelters.ts src/lib/contracts/shelters.test.ts
git commit -m "feat(contracts): add car/truck to shelter statistics"
```

---

## Task 4: Contract Layer — Shelter Description Assertion

**Files:**
- Modify: `src/lib/contracts/shelters.ts:328-344` (ShelterData + assertValidShelterData)
- Modify: `src/lib/contracts/shelters.test.ts:357-389` (assertValidShelterData tests)

**Step 1: Write the failing tests**

Add these tests inside the `assertValidShelterData` describe block (after line 388):

```typescript
it("accepts valid 'other' data with description", () => {
  expect(() =>
    assertValidShelterData({
      shelter_type: "other",
      max_occupants: 2,
      shelter_description: "Custom geodesic dome",
    }),
  ).not.toThrow();
});

it("rejects 'other' without description", () => {
  expect(() =>
    assertValidShelterData({
      shelter_type: "other",
      max_occupants: 2,
      shelter_description: null,
    }),
  ).toThrow(ContractError);
});

it("rejects 'other' with empty description", () => {
  expect(() =>
    assertValidShelterData({
      shelter_type: "other",
      max_occupants: 2,
      shelter_description: "",
    }),
  ).toThrow(ContractError);
});

it("accepts car without description", () => {
  expect(() =>
    assertValidShelterData({
      shelter_type: "car",
      max_occupants: 1,
    }),
  ).not.toThrow();
});

it("accepts truck without description", () => {
  expect(() =>
    assertValidShelterData({
      shelter_type: "truck",
      max_occupants: 1,
    }),
  ).not.toThrow();
});
```

**Step 2: Run test to verify it fails**

Run: `pnpm test -- src/lib/contracts/shelters.test.ts`
Expected: FAIL — `shelter_description` not on `ShelterData`, no assertion for "other"

**Step 3: Add description to ShelterData and implement assertion**

In `shelters.ts`, update `ShelterData` (line 328):
```typescript
export interface ShelterData {
  shelter_type: ShelterType;
  name?: string | null;
  max_occupants: number;
  rv_length_ft?: number | null;
  rv_amperage?: number | null;
  shelter_description?: string | null;
}
```

Add new assertion function (before `assertValidShelterData`, around line 336):
```typescript
/**
 * Assert shelter description is provided for "other" type
 */
export function assertShelterDescriptionIfOther(
  shelterType: ShelterType,
  description: string | null | undefined,
): void {
  if (shelterType === "other") {
    requires(
      description !== null && description !== undefined && description.trim().length > 0,
      'Shelter description is required when type is "other"',
    );
  }
}
```

Update `assertValidShelterData` (line 339):
```typescript
export function assertValidShelterData(data: ShelterData): void {
  assertValidShelterType(data.shelter_type);
  assertValidShelterName(data.name ?? null);
  assertValidMaxOccupants(data.max_occupants);
  assertRvFieldsIfRequired(data.shelter_type, data.rv_length_ft ?? null, data.rv_amperage ?? null);
  assertShelterDescriptionIfOther(data.shelter_type, data.shelter_description ?? null);
}
```

**Step 4: Run test to verify it passes**

Run: `pnpm test -- src/lib/contracts/shelters.test.ts`
Expected: ALL PASS

**Step 5: Commit**

```bash
git add src/lib/contracts/shelters.ts src/lib/contracts/shelters.test.ts
git commit -m "feat(contracts): add shelter description requirement for 'other' type"
```

---

## Task 5: Application Schema — Split car_truck

**Files:**
- Modify: `src/app/(public)/apply/schemas.ts:28-31` (step3Schema)

**Step 1: Update Zod enum**

In `schemas.ts` line 28, change:
```typescript
shelter_type: z.enum(["joining_rv", "bringing_rv", "shiftpod_tent", "car_truck", "unsure"], {
```
to:
```typescript
shelter_type: z.enum(["joining_rv", "bringing_rv", "shiftpod_tent", "car", "truck", "unsure"], {
```

**Step 2: Verify types compile**

Run: `npx tsc --noEmit --pretty 2>&1 | head -30`
Expected: No errors related to shelter_type (there may be pre-existing errors elsewhere)

**Step 3: Commit**

```bash
git add "src/app/(public)/apply/schemas.ts"
git commit -m "feat(apply): split car_truck into separate car and truck options"
```

---

## Task 6: Application Form UI — Split car/truck options

**Files:**
- Modify: `src/app/(public)/apply/components/step-3-logistics.tsx:7-13` (shelterTypes array)

**Step 1: Update shelter type options**

In `step-3-logistics.tsx`, replace the `shelterTypes` array (lines 7-12):
```typescript
const shelterTypes = [
  { value: "joining_rv", label: "I'm joining an existing RV" },
  { value: "bringing_rv", label: "I'm bringing an RV" },
  { value: "shiftpod_tent", label: "Shiftpod / Tent" },
  { value: "car_truck", label: "Car / Truck" },
];
```
with:
```typescript
const shelterTypes = [
  { value: "joining_rv", label: "I'm joining an existing RV" },
  { value: "bringing_rv", label: "I'm bringing an RV" },
  { value: "shiftpod_tent", label: "Shiftpod / Tent" },
  { value: "car", label: "Car" },
  { value: "truck", label: "Truck" },
];
```

**Step 2: Update showShelterMates logic**

In `step-3-logistics.tsx` line 26, change:
```typescript
const showShelterMates = shelterType && shelterType !== "car_truck";
```
to:
```typescript
const showShelterMates = shelterType && shelterType !== "car" && shelterType !== "truck";
```

**Step 3: Verify it compiles**

Run: `npx tsc --noEmit --pretty 2>&1 | head -30`
Expected: No new errors

**Step 4: Commit**

```bash
git add "src/app/(public)/apply/components/step-3-logistics.tsx"
git commit -m "feat(apply): split car/truck into separate radio options"
```

---

## Task 7: Shelter Registration Form — Add car, truck, other

**Files:**
- Modify: `src/components/shelters/create-shelter-form.tsx:69-74` (dropdown options)

**Step 1: Add new options to shelter type dropdown**

In `create-shelter-form.tsx`, replace the options block (lines 69-73):
```html
<option value="">Select type</option>
<option value="tent">Tent</option>
<option value="shiftpod">Shiftpod</option>
<option value="hexayurt">Hexayurt</option>
<option value="rv">RV</option>
```
with:
```html
<option value="">Select type</option>
<option value="tent">Tent</option>
<option value="shiftpod">Shiftpod</option>
<option value="hexayurt">Hexayurt</option>
<option value="rv">RV</option>
<option value="car">Car</option>
<option value="truck">Truck</option>
<option value="other">Other</option>
```

**Step 2: Add conditional description field**

After the RV conditional block (after line 105, after the `{isRV && (...)}` block), add:

```tsx
{shelterType === "other" && (
  <fieldset className="fieldset">
    <label htmlFor="shelter_description" className="fieldset-legend">
      Describe your shelter
    </label>
    <input
      id="shelter_description"
      name="shelter_description"
      type="text"
      className="input input-bordered w-full"
      placeholder="e.g., Geodesic dome, Yurt, Custom build..."
      required
    />
  </fieldset>
)}
```

**Step 3: Verify it compiles**

Run: `npx tsc --noEmit --pretty 2>&1 | head -30`
Expected: No new errors

**Step 4: Commit**

```bash
git add src/components/shelters/create-shelter-form.tsx
git commit -m "feat(shelters): add car, truck, other to registration form"
```

---

## Task 8: Admin Display — Label Mappings

**Files:**
- Modify: `src/components/admin/shelters-table.tsx:55-60`
- Modify: `src/components/shelters/shelter-card.tsx:64-69`
- Modify: `src/app/(portal)/admin/applications/[id]/page.tsx:33-37`

**Step 1: Update shelters-table.tsx labels**

In `shelters-table.tsx` lines 55-60, change:
```typescript
const shelterTypeLabels: Record<string, string> = {
  rv: "RV",
  tent: "Tent",
  shiftpod: "Shiftpod",
  hexayurt: "Hexayurt",
};
```
to:
```typescript
const shelterTypeLabels: Record<string, string> = {
  rv: "RV",
  tent: "Tent",
  shiftpod: "Shiftpod",
  hexayurt: "Hexayurt",
  car: "Car",
  truck: "Truck",
  other: "Other",
};
```

**Step 2: Update shelter-card.tsx labels**

In `shelter-card.tsx` lines 64-69, make the same change:
```typescript
const shelterTypeLabels: Record<string, string> = {
  rv: "RV",
  tent: "Tent",
  shiftpod: "Shiftpod",
  hexayurt: "Hexayurt",
  car: "Car",
  truck: "Truck",
  other: "Other",
};
```

**Step 3: Update application detail page labels**

In `admin/applications/[id]/page.tsx` lines 33-37, change:
```typescript
const shelterTypeLabels: Record<string, string> = {
  joining_rv: "Joining an existing RV",
  bringing_rv: "Bringing an RV",
  shiftpod_tent: "Shiftpod / Tent",
  car_truck: "Car / Truck",
};
```
to:
```typescript
const shelterTypeLabels: Record<string, string> = {
  joining_rv: "Joining an existing RV",
  bringing_rv: "Bringing an RV",
  shiftpod_tent: "Shiftpod / Tent",
  car: "Car",
  truck: "Truck",
};
```

**Step 4: Verify it compiles**

Run: `npx tsc --noEmit --pretty 2>&1 | head -30`
Expected: No new errors

**Step 5: Commit**

```bash
git add src/components/admin/shelters-table.tsx src/components/shelters/shelter-card.tsx "src/app/(portal)/admin/applications/[id]/page.tsx"
git commit -m "feat(admin): add car/truck/other to shelter type labels"
```

---

## Task 9: Shelter Map — Dimensions & Colors

**Files:**
- Modify: `src/app/(portal)/admin/shelters/map/shelter-map.tsx:26-32`

**Step 1: Add car and truck sizes**

In `shelter-map.tsx` lines 26-32, change:
```typescript
const SHELTER_SIZES: Record<string, { width: number; height: number; color: string }> = {
  rv: { width: 30, height: 10, color: "bg-blue-500" },
  shiftpod: { width: 12, height: 12, color: "bg-green-500" },
  tent: { width: 10, height: 10, color: "bg-yellow-500" },
  hexayurt: { width: 12, height: 12, color: "bg-purple-500" },
  other: { width: 10, height: 10, color: "bg-gray-500" },
};
```
to:
```typescript
const SHELTER_SIZES: Record<string, { width: number; height: number; color: string }> = {
  rv: { width: 30, height: 10, color: "bg-blue-500" },
  shiftpod: { width: 12, height: 12, color: "bg-green-500" },
  tent: { width: 10, height: 10, color: "bg-yellow-500" },
  hexayurt: { width: 12, height: 12, color: "bg-purple-500" },
  car: { width: 15, height: 6, color: "bg-orange-500" },
  truck: { width: 20, height: 7, color: "bg-red-500" },
  other: { width: 10, height: 10, color: "bg-gray-500" },
};
```

**Step 2: Commit**

```bash
git add "src/app/(portal)/admin/shelters/map/shelter-map.tsx"
git commit -m "feat(map): add car/truck dimensions and colors to shelter map"
```

---

## Task 10: Regenerate Types & Build Verification

**Step 1: Regenerate Supabase types**

Run: `npx supabase gen types typescript --local > src/types/database.ts`
Expected: Types file regenerated with `shelter_description` column

**Step 2: Run full build**

Run: `pnpm run build`
Expected: Build succeeds (no TypeScript errors from our changes)

**Step 3: Run contract tests**

Run: `pnpm test -- src/lib/contracts/shelters.test.ts`
Expected: ALL PASS

**Step 4: Run full test suite**

Run: `pnpm test`
Expected: Same pass rate as before (126 tests, pre-existing failures unchanged)

**Step 5: Commit types**

```bash
git add src/types/database.ts
git commit -m "chore: regenerate Supabase types with shelter_description column"
```

---

## Files Changed Summary

| File | Change |
|------|--------|
| `supabase/migrations/00090_add_car_truck_shelter_types.sql` | New migration |
| `src/lib/contracts/shelters.ts` | SHELTER_TYPES, ShelterData, assertShelterDescriptionIfOther, statistics |
| `src/lib/contracts/shelters.test.ts` | New tests for car/truck/other description |
| `src/app/(public)/apply/schemas.ts` | Zod enum: car_truck → car, truck |
| `src/app/(public)/apply/components/step-3-logistics.tsx` | Split radio options, update showShelterMates |
| `src/components/shelters/create-shelter-form.tsx` | Add car/truck/other + description field |
| `src/components/admin/shelters-table.tsx` | Label mappings |
| `src/components/shelters/shelter-card.tsx` | Label mappings |
| `src/app/(portal)/admin/applications/[id]/page.tsx` | Application label mappings |
| `src/app/(portal)/admin/shelters/map/shelter-map.tsx` | Car/truck dimensions |
| `src/types/database.ts` | Regenerated |
