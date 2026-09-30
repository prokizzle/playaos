# Decision: Retire the configurable task category/status plumbing

## Context

`tasks/categories.ts` read `task_phases` / `task_priorities` / `task_statuses` / `task_teams` by raw SQL
with built-in fallbacks, and the status contract carried options fed from those rows. None of the four
tables exists — no migration, schema, writer, or admin UI — so the reads always failed and fell back
(PLA-1283, follow-up to PLA-1151).

## Decision

Retire the configurable plumbing instead of adding the tables. The category getters return the built-in
lists; the task status contract enforces the built-in `open` / `completed` / `cancelled` model and
rejects anything else with a `ContractError`.

See [ADR-097](../../docs/decisions/097-retire-configurable-task-categories.md).

## Related

- [Feature: Shifts and Labor](../intent/feature-shifts-and-labor.md)
