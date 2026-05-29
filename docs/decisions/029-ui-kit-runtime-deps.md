# ADR-029: @playaos/ui-kit runtime deps for promoted AuditTimeline

**Status**: Accepted
**Date**: 2026-05-29
**Context**: `AuditTimeline` was promoted out of `apps/portal` into the shared `@playaos/ui-kit` so the platform org-audit mirror (`apps/platform/.../orgs/[orgId]/audit`) can reuse the same component instead of duplicating it (PLA-665, see `docs/superpowers/specs/2026-05-28-audit-mirror-platform-design.md`). The component renders relative timestamps and status icons, so promoting it added `date-fns` (`formatDistanceToNow`) and `lucide-react` (icons) as **runtime dependencies** of the kit. Adding deps to a shared kit expands the dependency footprint for every consumer of `@playaos/ui-kit`, which is an ADR trigger per `CLAUDE.md`.

## Decision

`@playaos/ui-kit` takes `date-fns` and `lucide-react` as runtime `dependencies` (plus the test devDeps needed for the component's spec). Both libraries already exist elsewhere in the monorepo, so this introduces no genuinely new third-party packages — it only adds them to the kit's own dependency set so the promoted component is self-contained.

## Rationale

`AuditTimeline` is the only kit component that needs relative-time formatting and these icons today, but the alternative — duplicating the component in `apps/platform` — would mean two copies drifting out of sync, which is exactly what the kit exists to prevent (ADR-005, ADR-006). Declaring the deps on the kit keeps the component portable and lets any future consumer reuse it without re-wiring formatting/icon imports.

## Consequences

### Good

- `AuditTimeline` is self-contained and reusable across apps from a single source of truth.
- No new third-party packages enter the monorepo; both deps were already present.

### Bad

- Every `@playaos/ui-kit` consumer now pulls `date-fns` + `lucide-react` transitively, a slightly larger footprint even if it imports only unrelated primitives. Tree-shaking mitigates bundle impact but not the dependency surface.

## What we considered and rejected

- **Duplicate the component in `apps/platform`** — rejected; defeats the point of the shared kit and creates drift.
- **Pass formatted strings/icon nodes in as props** — rejected for this slice; it would push formatting/icon concerns onto every caller and complicate the component's API for no current benefit.
