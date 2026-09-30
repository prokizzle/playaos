# ADR-097: Retire the configurable task category/status plumbing

**Status**: Accepted
**Date**: 2026-09-29
**Context**: PLA-1283, following PLA-1151. `packages/portal-data/src/tasks/categories.ts` read four per-camp configuration tables (`task_phases`, `task_priorities`, `task_statuses`, `task_teams`) by raw SQL with `try/catch` fallbacks to built-in lists, and the task-status contract carried `allowedStatusSlugs` / `completedSlug` / `cancelledSlug` / `terminalSlugs` options fed from those rows. None of the four tables exists: no migration, no Drizzle schema, no writer, no admin surface. Every read threw and returned the fallback, so the "configurable" feature was aspirational dead code. PLA-86 already collapsed task status to three built-in states (`open`/`completed`/`cancelled`).

## Decision

Retire the configurable plumbing rather than add the tables. `categories.ts` returns the built-in phase/priority/status/team lists directly (no `dbAdmin`, no `unstable_cache`, no raw SQL), and the status contract enforces the built-in three-state model — an unknown destination or stored status is a `ContractError`, not a configurable case.

## Rationale

Nothing can populate the tables: no migration created them, no code writes them, no admin UI edits them. Keeping the reads means every task page pays four failing queries (caught, so slow and noisy) to regenerate constants. Adding the tables for an unused surface would be the opposite trade — schema, RLS, Drizzle types, and a config UI for a feature no camp asked for. If a camp later needs a custom status set, the decision flips and the table arrives with its writer and UI in the same change.

## Consequences

- `assertValidTaskStatus` / `assertValidTaskStatusTransition` / `assertTaskStatusTransitionContract` take no options; the admin actions and `POST /api/admin/tasks` no longer load status rows, and the API body is `z.enum(TASK_STATUSES)` again.
- `statusContractOptions` is removed.
- The generic `completedSlug` / `cancelledSlug` / `terminalSlugs` parameters on the dependency/completion helpers remain as optional overrides with built-in defaults; they are not wired to any config source.
- Supersedes the custom-slug handling added for PLA-1151 (that bug is now unreachable).

## Files

- `packages/portal-data/src/tasks/categories.ts`
- `packages/portal-data/src/contracts/tasks.ts`
- `packages/portal-data/src/tasks/task-status-contract.ts`
- `apps/portal/src/app/admin/tasks/actions.ts`
- `apps/portal/src/app/api/admin/tasks/route.ts`
