# 065. Keep `@playa-os/shared` and `@playa-os/portal-data` as separate packages

**Status:** Accepted
**Date:** 2026-07-31
**Context:** `packages/shared` is small (~10 modules) while camp domain logic lives
in `packages/portal-data`. A tech-debt item (PLA-930) framed that as an “anemic
shared package” and suggested either absorbing portal-data into shared or
deleting shared and renaming portal-data.

## Decision

**Keep both packages.** They are not two implementations of the same layer:

| Package | Role | May depend on |
|---|---|---|
| `@playa-os/shared` | **Leaf platform primitives** — host/domain helpers, feature flags, Burning Man public API client, storage helpers, embed constants, client-safe `ForbiddenError`, profile role constants usable without Postgres | External libs only (no `@playa-os/db`, no portal-*) |
| `@playa-os/portal-data` | **Camp domain layer** — contracts, queries, mutations, email/payments/applications/members orchestration | `@playa-os/db`, `@playa-os/shared`, portal-infra as needed |

Dependency arrow is one-way: `portal-data → shared`. Never the reverse.

### Put new code in `shared` when

- It has **no Drizzle / org-scoped DB** dependency
- It must be importable from **client bundles**, MCP, API middleware, or casl
  without pulling portal server actions
- It is a **cross-app constant or pure helper** (e.g. `BASE_DOMAIN`, `orgOrigin`,
  `validateShiftAssignment`, `isAdminRole`)

### Put new code in `portal-data` when

- It **reads or writes camp data**, or encodes camp business rules that assume
  org context / profile rows
- It is a **contract** over DB enums/statuses that other portal packages share
- It orchestrates **integrations that are camp-tenant-scoped** (Crowded,
  Givebutter connect, Resend templates keyed by org)

### Explicitly rejected

1. **Merge portal-data into shared** — would force DB and server orchestration
   into every shared consumer (MCP, casl, client). Breaks CRP and client bundles.
2. **Delete shared / rename portal-data to “shared”** — erases the leaf layer;
   API middleware and UI kits would import a “domain” package that pulls Postgres.
3. **Duplicate leaf helpers inside portal-data** — prefer importing
   `@playa-os/shared` (or a shared subpath). Contracts may **re-export** shared
   helpers for a camp-facing API (see profile-role / `isAdminRole`).

## Rationale

Shared looks “anemic” because it is doing its job: staying a leaf. Portal-data
looks “heavy” because it owns the product domain. Collapsing them optimizes for
package count, not for dependency direction or bundle safety.

Role/status constant consolidation (PLA-917) belongs in **shared** with
portal-data contracts re-exporting — that is the intended growth pattern, not
evidence that one package should absorb the other.

## Consequences

### Good

- Clear rule for agents and humans: leaf vs camp domain
- Client-safe errors and host helpers stay out of DB-touching graphs
- portal-data can keep growing without making shared a dumping ground

### Bad / follow-ups

- Contributors must still choose correctly; READMEs + this ADR are the guardrail
- Residual duplicates (e.g. local `ADMIN_ROLES` arrays in `@playa-os/db`) should
  migrate to shared opportunistically without creating `db → portal-data` edges
- Role / `ADMIN_ROLES` imports should use `@playa-os/shared/types` (or a future
  `/roles` path), not the package barrel — the barrel also evaluates
  `feature-flags.ts`, which constructs an AppConfig client at module load
- `ForbiddenError` exists in both `@playa-os/shared` (plain `Error` + `code`) and
  `@playa-os/portal-infra` (`ActionError` subclass). That split is intentional:
  shared for leaf/casl/client; portal-infra for server-action categorization
