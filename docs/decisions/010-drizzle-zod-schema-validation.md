# ADR-010: Use drizzle-zod for Schema-Derived Validation

**Date:** 2026-05-08
**Status:** Accepted

## Context

API routes and server actions validate request bodies with hand-written Zod schemas that duplicate field definitions already present in the Drizzle ORM schema. When DB columns change (e.g. a new enum value is added), both the Drizzle schema and the corresponding Zod schema must be updated independently — the PR #205 `transportMode` enum mismatch (`"driving"/"flying"` vs `"personal_vehicle"/"rv"`) is a concrete example of this drift.

## Decision

Add `drizzle-zod` as a root workspace dependency. Use `createInsertSchema` / `createSelectSchema` to derive Zod validators directly from Drizzle table definitions, replacing hand-written schemas wherever the shape maps 1:1 to a table.

## Consequences

- **Single source of truth:** Drizzle schema drives both DB queries and request validation. Adding an enum value to the schema automatically propagates to validation.
- **Reduced boilerplate:** Removes large blocks of manually-maintained Zod field lists in route handlers and server actions.
- **Minor coupling:** Validation schemas now reference Drizzle table objects, so routes that import them transitively pull in the full schema file. Acceptable given the schema is already a near-universal import.
- **Partial adoption acceptable:** Routes that need custom transformations (e.g. `z.coerce`, discriminated unions, extra cross-field refinements) can keep hand-written schemas or compose from a derived base.

## Alternatives Considered

- **Continue hand-written schemas:** Low effort but the drift problem persists; rejected.
- **Zod-first with drizzle-zod bidirectional generation:** Requires drizzle-zod's `createInsertSchema` plus separate column overrides; more control but higher ceremony for simple tables; deferred to per-route discretion.
