# WAFW-238 Design: Centralize Profile Query Helpers

## Objective

Centralize profile-table access in `@/lib/queries/profiles` and replace widespread direct `.from("profiles")` usage across the codebase with shared helper APIs.

This work is delivered in a single PR, enforces a hard CI guard against new direct profile queries, and includes comprehensive testing including state-based and property-based (`fast-check`) coverage.

## Scope and Constraints

- Single PR rollout.
- Hard CI enforcement: no direct `.from("profiles")` outside approved helper files.
- Full test touch-up across touched modules.
- Preserve behavior unless correctness/security issues are explicitly addressed.

## Recommended Approach

Use a pattern-first migration with helper-first contracts:

1. Expand and stabilize helper API in `src/lib/queries/profiles.ts`.
2. Migrate usage by query-pattern buckets across the repo.
3. Add and enforce CI guard.
4. Complete comprehensive tests (unit, state-based, property-based, and touched-module updates).

## Helper Architecture and Contracts

### Canonical helper entrypoint

`src/lib/queries/profiles.ts` is the single entrypoint for profile reads and role checks.

### Helper surface

- Existing standardized helpers:
  - `getProfileById(supabase, id, fields?)`
  - `getProfileByEmail(supabase, email, fields?)`
  - `listProfiles(supabase, filters?, fields?)`
  - `requireAdminProfile(supabase, userId)`
- Added role-oriented helpers:
  - `requireProfileRole(supabase, userId, allowedRoles)`
  - `hasProfileRole(supabase, userId, allowedRoles)`
  - `getProfileSummaryById(supabase, userId)`

### Contract rules

- No direct profile table queries outside allowlist files.
- Helper APIs take `supabase` as first parameter.
- `require*` helpers throw domain-specific errors for forbidden/missing access.
- Non-`require*` helpers preserve explicit caller-controlled behavior.

## Single-PR Migration Workflow

### Phase A: Foundation

- Finalize helper API and helper tests first.

### Phase B: Role-check pass

- Replace role-check chains (for example, selecting role and checking admin/super_admin) with helper calls.

### Phase C: Profile-by-id pass

- Replace direct id lookups with `getProfileById`/summary helpers.

### Phase D: Profile-by-email pass

- Replace direct email lookups with `getProfileByEmail`.

### Phase E: Residual pass

- Replace remaining profile reads.
- Document explicit exceptions if unavoidable.

## Hard CI Guard

Add an explicit guard command (for example `pnpm check:profiles-queries`) that fails if `from("profiles")` appears outside allowlisted paths.

### Initial allowlist

- `src/lib/queries/profiles.ts`
- `src/lib/queries/profiles.test.ts`
- Any temporary exceptions must be explicit and documented.

### Enforcement points

- Local command for developers.
- CI required check in pipeline.

## Testing Strategy

### Core testing goals

- Ensure behavioral parity after refactor.
- Strengthen confidence in role and auth semantics.
- Catch edge cases with generated input models.

### 1) Helper unit tests

- Cover all helper variants and error semantics.
- Validate role combinations and field selection behavior.

### 2) Refactored module tests (full touch-up)

- Update tests in each touched file/feature area.
- Verify outcomes remain unchanged after helper substitution.

### 3) State-based tests

- Introduce model/state-machine tests for profile-access behavior:
  - states such as missing profile, member, admin, super_admin
  - transitions through helper calls
  - expected authorization outcomes by state

### 4) Property-based tests (`fast-check`)

- Generate role/status/profile inputs and verify invariants:
  - `requireProfileRole` throws iff `hasProfileRole` is false.
  - helper decisions never escalate privilege.
  - equivalent role sets yield equivalent decisions.
- Use shrinking to isolate minimal failing cases.

### Validation commands

- `npx biome check`
- `pnpm tsc --noEmit`
- `pnpm test --passWithNoTests`
- `pnpm check:profiles-queries`

## Risks and Mitigations

### Risk: semantic drift in `.single()` vs `.maybeSingle()`

- Mitigate with explicit helper contracts and targeted regression tests.

### Risk: broad PR introduces noisy review

- Mitigate with phase-grouped commits and clear PR structure.

### Risk: incomplete migration creates policy gaps

- Mitigate with hard CI guard and explicit allowlist.

## Rollback Strategy

- Revert PR or specific commit groups if regressions appear.
- If urgent exceptions are needed, gate them with explicit temporary allowlist entries and follow-up cleanup tasks.

## Success Criteria

- Direct profile queries centralized in helper layer.
- CI guard prevents regressions.
- Full validation passes.
- State-based and property-based tests are present and meaningful for auth/query invariants.
