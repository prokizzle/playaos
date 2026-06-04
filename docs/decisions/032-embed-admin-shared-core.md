# 032 — Embed admin surfaces re-homed via a shared portal-data core

**Status:** Accepted
**Date:** 2026-06-04
**PR:** #596

## Context

ADR-031 (#574) made the root `src/` app marketing-only and deleted its API routes. That deletion removed two embed REST surfaces that had **not** been migrated to their new home in `services/api`:

- The waiver embed routes (PLA-588) — since restored (PLA-701, #593/#594).
- The **admin** embed routes (PLA-489): `PATCH /api/embed/v1/admin/applications/[id]` (application status transition) and the member admin routes.

Beyond the routes, #574 also deleted the routes' **domain core**. The unified `transitionApplicationForOrg` state machine (`src/lib/applications/transition.ts`) is gone. The only surviving implementation of application transitions lives **inline inside the `services/api` tRPC routers**, as a *parallel, per-action* set of procedures (`approve`/`reject`/`waitlist`/`sendInterviewInvite`/`markInterviewComplete`) that throw `TRPCError` — shaped differently from the embed contract's single `transition({ to })`.

Consequence: `@playaos/api-client` (0.2.0 on npm) ships `admin.applications.transition` and `admin.members.*` methods that return 404. BRC and any external consumer are blocked. PLA-698 (admin annotations) also needs a working `embed/admin` foundation.

## Decision

Re-home deleted embed surfaces by recovering their **domain core into `@playa-os/portal-data`** as framework-agnostic helpers:

- `db`-injected (no module-level database import) so any caller passes its own connection/transaction.
- `Result`-returning (`{ ok: true, value } | { ok: false, code, error }`) — no framework-specific exceptions.
- DB-only side-effects for now; applicant email/push are deferred to the workers service (matching the current tRPC procedures, which also skip them via `TODO`s).

Build the embed routes as Hono routers under `services/api/src/routes/embed/admin/*` on top of that core. Authenticate with `authenticateEmbedAdminRequest` (Bearer admin JWT; org + role from verified claims). CORS is handled by the existing global middleware — no per-route CORS helpers.

The `services/api` **tRPC routers keep their existing per-action implementation for now.** Converging them onto the shared core (removing the duplication) is deferred to avoid changing production behavior in the same change that restores the embed surface.

This ADR establishes the pattern; the first application is PLA-702 sub-project 1 (applications transition core + embed route).

## Alternatives Considered

### Alternative 1: Duplicate the mutation logic directly in the embed routes
- **Pros**: Fastest; no shared-package change; restores the broken `admin.*` methods immediately.
- **Cons**: A third copy of the transition logic (root core was deleted, tRPC has one, embed would get another). Guaranteed drift across surfaces that mutate application + profile status, member role, and capacity — exactly the kind of state machine where drift causes data bugs.
- **Why not**: The whole point of "core" is one validated implementation. Duplication here is the most dangerous place to cut that corner.

### Alternative 2: Extract the core *out of* the tRPC routers and repoint tRPC now
- **Pros**: Single source of truth immediately; no duplication.
- **Cons**: The tRPC procedures are per-action and production-critical (apps/portal + services/api consume them); refactoring them onto a unified core in the same change that restores the embed surface risks behavior regressions, and couples a risky refactor to an urgent unblock.
- **Why not**: Deferred, not rejected. The shared core is built now; tRPC convergence is a follow-up under PLA-702 once the core is proven by the embed route + tests.

### Alternative 3: Have BRC consume tRPC instead of the embed REST API
- **Pros**: No re-home needed; the logic already exists in tRPC.
- **Cons**: `@playaos/api-client`'s entire admin surface is REST `admin.*`; BRC already integrates against it. Switching consumers to tRPC abandons the published client contract.
- **Why not**: The published api-client contract is the integration surface; honor it.

## Consequences

- Restores `admin.applications.transition` (and, in sub-project 2, the member admin routes) for external consumers — unblocks BRC and PLA-698.
- Introduces **temporary duplication** between the shared portal-data core and the tRPC per-action procedures, tracked under PLA-702 for convergence.
- No schema change. No change to tRPC behavior. Applicant email/push remain unsent until wired into workers (a pre-existing gap, unchanged here).
