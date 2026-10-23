# Add Car, Truck, and Other Shelter Types

**Date:** 2026-02-05
**Status:** Approved

## Summary

Add `car` and `truck` as distinct shelter types and unhide `other` with a required description field. Updates both the shelter registration system and the application form for consistency.

## Decisions

| Question | Decision |
|----------|----------|
| Granularity | Separate `car` + `truck` (different map footprints) |
| Shared occupancy | Allowed, default to 1 |
| "Other" behavior | Visible with required description text field |
| Power hookups | No power for car or truck |
| Application form | Split `car_truck` into `car` and `truck` |

## Changes

### 1. Database Migration

- Alter `shelters.shelter_type` CHECK constraint: add `car`, `truck`
- Add `shelter_description TEXT` column to `shelters` (nullable, expected for `other`)
- Alter `applications.shelter_type` CHECK constraint: replace `car_truck` with `car`, `truck`
- Data migration: update existing `car_truck` application values to `car`

### 2. Contract Layer (`src/lib/contracts/shelters.ts`)

- `SHELTER_TYPES`: add `"car"`, `"truck"`
- New `assertShelterDescriptionIfOther()`: requires non-empty description when type is `other`
- `ShelterData` interface: add `shelter_description?: string | null`
- `assertValidShelterData()`: call new assertion
- `calculateShelterStatistics()`: add `car: 0`, `truck: 0` to `by_type`
- No changes to: RV logic, power logic, fee calculator, occupancy, assignments

### 3. UI: Shelter Registration (`create-shelter-form.tsx`)

- Add Car, Truck, Other to type dropdown
- Show "Describe your shelter" text input when `other` selected (required)
- Default `max_occupants` to 1 for car/truck

### 4. UI: Application Form (`step-3-logistics.tsx`)

- Split `car_truck` into two options: "Car" and "Truck"
- Update `showShelterMates` logic: hide for both `car` and `truck`

### 5. UI: Admin Display

- `shelters-table.tsx`: add label mappings for car, truck, other
- `shelter-card.tsx`: add label mappings, show description for other
- `admin/applications/[id]/page.tsx`: update shelterTypeLabels

### 6. Shelter Map (`shelter-map.tsx`)

- `car: { width: 15, height: 6, color: "bg-orange-500" }`
- `truck: { width: 20, height: 7, color: "bg-red-500" }`

### 7. Schemas & Validation

- `step3Schema`: accept `"car"` and `"truck"` instead of `"car_truck"`
- `shelters.test.ts`: add car/truck to type tests, add description assertion tests

### Files Changed

| File | Change |
|------|--------|
| `supabase/migrations/00090_*.sql` | New migration |
| `src/lib/contracts/shelters.ts` | Types, validation |
| `src/lib/contracts/shelters.test.ts` | Tests |
| `src/components/shelters/create-shelter-form.tsx` | Dropdown + description field |
| `src/components/admin/shelters-table.tsx` | Labels |
| `src/components/shelters/shelter-card.tsx` | Labels |
| `src/app/(portal)/admin/shelters/map/shelter-map.tsx` | Dimensions |
| `src/app/(public)/apply/components/step-3-logistics.tsx` | Split car/truck |
| `src/app/(public)/apply/schemas.ts` | Zod enum update |
| `src/app/(portal)/admin/applications/[id]/page.tsx` | Labels |
