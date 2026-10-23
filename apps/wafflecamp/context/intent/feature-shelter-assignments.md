# Feature: Shelter/RV Assignments

## What
Models camp shelters (tents/yurts/RVs) and assigns members to them with an owner/lead and shared occupants, capturing RV attributes (length, amperage, type) for electrical and space planning.

## Why
Physical camp layout and power load must be planned before playa. Structured shelter + assignment records (vs a spreadsheet) enable occupancy validation, power rollups, and member self-serve shelter views.

## Acceptance Criteria
- Shelters have a type and RV attributes where applicable; assignments mark an owner/lead and confirmed occupants.
- Power summary rolls up RV amperage (30/50/100A) for electrical planning.
- Shelter + occupancy data feeds the bookkeeping export.

## Related
- [Project Intent](project-intent.md)
- [Decision: Shelter/RV Assignments](../decisions/006-shelter-assignments.md)

## Status
- **Created**: 2026-06-26 (Phase: Intent)
- **Status**: Draft

- [Decision: Remaining mobile API parity](../decisions/016-mobile-api-parity.md)
