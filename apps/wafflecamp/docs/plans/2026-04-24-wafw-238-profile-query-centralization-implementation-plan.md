# WAFW-238 Implementation Plan: Centralize Profile Query Helpers

## Goal

Replace direct `from("profiles")` query usage with shared helper functions in `@/lib/queries/profiles`, enforce the policy via CI, and deliver broad regression confidence including state-based and property-based tests.

## Deliverables

- Expanded/standardized profile helper API in `src/lib/queries/profiles.ts`.
- Refactor of direct profile queries across the codebase to helper usage.
- CI guard that blocks new direct `from("profiles")` usage outside allowlist.
- Comprehensive test updates across touched areas, including:
  - helper unit tests
  - state-based tests
  - property-based tests via `fast-check`

## Work Phases

## Phase 1: Helper API hardening

1. Add/standardize helper APIs:
   - `requireProfileRole`
   - `hasProfileRole`
   - `getProfileSummaryById`
2. Align helper error semantics and naming consistency.
3. Update/add helper unit tests.

Exit criteria:
- Helper API compiles.
- `profiles` helper tests pass.

## Phase 2: Role-check migration pass

1. Replace role-check patterns (`select("role")...`) with helper calls.
2. Update all impacted tests for touched modules.

Exit criteria:
- No direct role-check query chains remain.
- Updated module tests pass.

## Phase 3: Profile-by-id migration pass

1. Replace profile-by-id direct queries with helper usage.
2. Normalize field selection to helper constants where possible.
3. Update tests in all touched files.

Exit criteria:
- No direct by-id profile fetch patterns remain outside allowlist.
- Tests pass for all changed modules.

## Phase 4: Profile-by-email migration pass

1. Replace email lookups with `getProfileByEmail`.
2. Reconcile `.single()` vs `.maybeSingle()` behavior explicitly at call sites.
3. Update corresponding tests.

Exit criteria:
- No direct by-email profile queries remain outside allowlist.
- Tests pass with unchanged behavior.

## Phase 5: Residual migration + policy enforcement

1. Sweep remaining direct `from("profiles")` usage.
2. Create guard script (for example `pnpm check:profiles-queries`) that:
   - scans for `from("profiles")`
   - fails outside allowlisted files
3. Integrate guard into CI required checks.

Exit criteria:
- Guard fails on violations.
- Repo is clean against policy.

## Phase 6: Advanced correctness testing

1. Add state-based tests for helper auth/query behavior.
2. Add property-based tests with `fast-check` for core invariants:
   - throw/no-throw parity (`require*` vs `has*`)
   - no privilege escalation
   - role-set equivalence invariants
3. Ensure test shrinking produces actionable failures.

Exit criteria:
- State-based and property-based suites pass and run reliably in CI.

## Validation Checklist

- `npx biome check`
- `pnpm tsc --noEmit`
- `pnpm test --passWithNoTests`
- `pnpm check:profiles-queries`
- `coderabbit review --plain --type uncommitted --no-color`

## Risk Management

- Semantic drift risk from query behavior differences:
  - mitigate via helper contract tests and call-site regression tests.
- Large diff risk:
  - mitigate by phase-grouped commits and explicit PR narrative.

## Suggested Commit Grouping

1. Helper API + helper tests
2. Role-check migration
3. By-id migration
4. By-email migration
5. Residual migration + CI guard
6. State/property-based tests

## Completion Criteria

- Direct profile queries are centralized.
- CI guard is active and enforced.
- Full test suite (including state/property-based) passes.
