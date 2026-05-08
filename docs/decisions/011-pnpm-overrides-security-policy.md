# ADR-011: pnpm.overrides policy for transitive dependency security patching

**Status**: Accepted
**Date**: 2026-05-08
**Context**: Several transitive dependencies (not direct deps) contained known CVEs. Direct dependency upgrades would require coordinated major-version migrations (e.g., Astro v5→v6). A lighter-weight mechanism was needed to force safe resolved versions without touching direct dep specifiers.

## Decision

Use `pnpm.overrides` in the root `package.json` to force minimum safe versions of vulnerable transitive dependencies (CVE remediation). For each **security override** added via this policy, the range **must** include an explicit exclusive upper bound capped at the major version *after the currently resolved major* (e.g., if CI resolves to v14, cap at `<15.0.0`). This prevents further unintended drift while preserving the version that has already been validated by CI.

> **Scope**: this policy applies to overrides added for CVE remediation. Pre-existing version-pin overrides (`react: "19.2.5"`) and compatibility overrides (`minimatch: ">=10.2.1"`) pre-date this ADR and are governed separately.

## Rationale

- **Targeted**: overrides affect only pnpm's resolution graph — no direct dep specifiers change, no migration work required
- **Auditable**: all overrides live in one place (`package.json` `pnpm.overrides`), documented by this ADR and individual PR descriptions
- **CI-compatible**: pnpm records override specifiers in the lockfile; `--frozen-lockfile` on CI works correctly as long as the lockfile is regenerated after each override change
- **Upper-bound rule caps future drift**: `>=11.1.1` for uuid resolved to uuid@14 in practice (multiple major jumps), proving that open lower-bound ranges are insufficient; cap at `<(resolved_major + 1)` to stop further drift without downgrading the already-tested version

## Consequences

### Good
- Eliminates HIGH CVEs in transitive deps without requiring upstream consumers to release fixes
- Single-file audit trail for all forced resolutions
- pnpm lockfile still pins exact versions; no runtime ambiguity

### Bad
- Overrides mask the real fix (updating the direct consumer to a non-vulnerable version); each override is tech debt to retire when the upstream dep drops the vulnerable transitive
- Lockfile importer section records the override specifier instead of the original package.json specifier for workspace packages that also declare the overridden package as a direct dep — visually confusing but functionally correct (CI passes)
- Must re-run `pnpm install` and commit the updated lockfile whenever overrides change

## Policy (security overrides only)

1. **Cap at `<(resolved_major + 1).0.0`** — after `pnpm install`, check what major version resolved and set the upper bound one major higher (e.g., resolves to v14 → `<15.0.0`)
2. **Prefer targeted overrides** (`package>transitive: version`) over global ones when the vulnerable chain is narrow and known
3. **Retire overrides** when the direct consumer releases a version that no longer depends on the vulnerable transitive
4. **Document each addition** in the PR description with the CVE or advisory link
5. **Regenerate lockfile** after every override change and commit `pnpm-lock.yaml`

## What we considered and rejected

- **Upgrade the direct consumer** — Astro v5→v6 is a significant migration; out of scope for a security patch PR. For other packages (exceljs, svix) the transitive uuid version was not a user-visible concern
- **`pnpm audit --fix`** — Runs upstream `npm audit fix` semantics; often upgrades direct deps to incompatible major versions and doesn't respect workspace constraints
- **Yarn resolutions** — Not applicable; the project uses pnpm workspaces
