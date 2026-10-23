# Decision: Shelter/RV Assignments Technical Approach

## Context
Modeling camp shelters and member assignments with power/space planning.

## Decision
`shelters` rows carry type and RV attributes (`rv_length_ft`, `rv_amperage`, `rv_type`); `shelter_assignments` link members to a shelter with an owner/lead flag and a `confirmed` status. Derive a power summary by bucketing RV amperage into labeled buckets (30 Amp / 50 Amp / 100 Amp). Member-facing shelter views and the bookkeeping export read these tables.

## Rationale
Relational shelter + assignment records (vs a spreadsheet) enable occupancy validation, ownership/lead tracking, and electrical-load rollups for playa planning.

## Alternatives Considered
- **Spreadsheet-only** — no validation, no links to member records.
- **Free-form text on profile** — no power rollups or occupancy integrity.

## Outcomes
- **2026-10-06:** Admin shelter table and map reads now use the PlayaOS facade; RV dues badges use the existing dues facade. Shelter assignments, map placement, and shelter CRUD writes remain Supabase-backed. The member-picker profile list and shelter slot-limit setting also remain direct Supabase reads until matching API projections exist.

## Related
- [Project Intent](../intent/project-intent.md)
- [Feature: Shelter/RV Assignments](../intent/feature-shelter-assignments.md)
- [Decision: Tech Stack](001-tech-stack.md)

## Status
- **Created**: 2026-06-26 (Phase: Intent)
- **Status**: Accepted
