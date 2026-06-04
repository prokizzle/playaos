# Applications Admin Transition Core + Embed Route — Design

**Date:** 2026-06-04
**Status:** Approved (pending implementation)
**Issue:** PLA-702 (sub-project 1 of the admin-embed re-home). Blocks PLA-698.
**Related:** PLA-489 (original admin embed surface, deleted in #574), PLA-701 (waiver re-home precedent), #574 (the deletion).

## Problem

PLA-489's admin embed REST surface (`PATCH /api/embed/v1/admin/applications/[id]` — application status transition) was built at root in #503, deleted in #574 (root → marketing-only), and never migrated to `services/api`. `@playaos/api-client@0.2.0` ships `admin.applications.transition`, which now hits a 404.

Unlike the waiver routes, the mutation **logic** was also deleted: the unified `transitionApplicationForOrg` core (`src/lib/applications/transition.ts`) is gone. The current `services/api` tRPC router has a *parallel, per-action* implementation (`approve`/`reject`/`waitlist`/`sendInterviewInvite`/`markInterviewComplete`), shaped differently from the embed contract's single `transition({ to })`.

## Goal

Recover the unified transition core into a shared package and build the embed admin transition route on it — restoring `admin.applications.transition` for external-camp dashboards (BRC) and establishing the `embed/admin` foundation that PLA-698 needs.

## Non-goals (explicit, to bound scope)

- **Do NOT modify the tRPC routers.** Their per-action procedures keep their current implementation, preserving production behavior with zero risk. Converging tRPC onto the shared core (dedup) is a tracked follow-up, not this work.
- **Do NOT revive the deleted email/analytics side-effects.** The recovered core performs DB-only effects, matching the current tRPC behavior (its email/push are unimplemented `TODO`s). A `// TODO: SES/workers` marker is left for later.
- Member admin routes (create/update/deactivate) — PLA-702 sub-project 2, separate spec.
- Annotations — PLA-698, separate.

## Architecture

```
@playaos/api-client  admin.applications.transition(id, {to, rejectionReason}, {accessToken})
        │  PATCH /api/embed/v1/admin/applications/:id   (Bearer admin JWT)
        ▼
services/api  routes/embed/admin/applications.ts  (Hono)
        │  authenticateEmbedAdminRequest → Zod → core → map Result→HTTP
        ▼
@playa-os/portal-data  applications/transition.ts  transitionApplicationForOrg({db, ...}) → Result
```

### Component 1 — shared core (recovered)

`packages/portal-data/src/applications/transition.ts`

```ts
transitionApplicationForOrg(input: {
  db: PostgresJsDatabase | Tx;      // passed in (no module-level db import)
  orgId: string;
  applicationId: string;
  to: ApplicationStatus;
  actorProfileId: string;
  rejectionReason?: string;
}): Promise<
  | { ok: true;  value: { applicationId: string; status: ApplicationStatus } }
  | { ok: false; code: "not_found" | "invalid_transition" | "capacity" | "internal"; error: string }
>
```

Recovered verbatim from git `70cff88d:src/lib/applications/transition.ts`, with these adaptations:
- **Deps repointed to portal-data** (all confirmed present): `contracts` (`assertValidTransition`, `canApprove`, `canSendInterviewInvite`, `canMarkInterviewComplete`, `assertValidProfileTransition`, `assertApplicationProfileSync`, `ContractError`, `ApplicationStatus`, `ProfileStatus`), `gates/plan-limits` (`checkPlanLimit`, `PlanLimitError`), schema (`applications`, `profiles`, `memberCampYears`, `organizations`, `applicationAuditLogs`), `logError` from `@playa-os/portal-infra/errors/logger`.
- **`db` is a parameter** (not the deleted root `@/lib/drizzle`).
- **`auditActionForTransition` helper recovered** into the same file (maps target → audit action: approved/rejected/interview_invite_sent/status_changed).
- **Side-effects removed:** the trailing `await dispatchTransitionSideEffects(...)` (email/analytics, deleted deps) is dropped; replaced with `// TODO(PLA-702): dispatch status email/push via SES/workers when wired`. The function returns immediately after the transaction.

Transaction body (unchanged from the recovered core): load application (org-scoped, else `not_found`) → `assertValidTransition` → per-target guards (`approved`: `canApprove` + `SELECT … FOR UPDATE` org lock + `checkPlanLimit("members")`; `invite_sent`: `canSendInterviewInvite` + interviewer auto-assign via `get_next_interviewer()`, abort if none; `interviewed`: `canMarkInterviewComplete`) → `assertValidProfileTransition` → update application + profile status (decision fields on approve/reject/waitlist, `role="member"` on approve, `rejectionReason`, `reviewedAt`+`assignedInterviewerId` on invite_sent, `interviewedAt` on interviewed) → `memberCampYears` upsert on approve → `assertApplicationProfileSync` → `applicationAuditLogs` insert. Errors: `PlanLimitError`→`capacity`, `ContractError`→`not_found`|`invalid_transition`, else `logError`+`internal`.

All columns the core writes (`decisionMadeByUserId`, `interviewedAt`, `decisionMadeAt`, `assignedInterviewerId`, `reviewedAt`) confirmed present on the current schema. No migration.

### Component 2 — embed route

`services/api/src/routes/embed/admin/applications.ts` (Hono router `embedAdminApplications`)

`PATCH /:id`:
1. `authenticateEmbedAdminRequest(c.req.raw as unknown as NextRequest)` (Bearer-only admin JWT; orgId + role from claims; non-admin → 403; bad token → 401). On error → `c.json({ error, code: "auth" }, auth.status)`.
2. Parse JSON (invalid → 400 `invalid_json`). Zod: `{ to: z.enum(APPLICATION_STATUSES), rejectionReason: z.string().optional() }` (invalid → 400 `validation`).
3. `transitionApplicationForOrg({ db, orgId: auth.orgId, applicationId: c.req.param("id"), to, actorProfileId: auth.profileId, rejectionReason })`.
4. Map Result: `not_found`→404, `invalid_transition`→400, `capacity`→409, `internal`→500, each `c.json({ error, code }, status)`. Success → `c.json({ applicationId, status }, 200)`.

Mounted in `services/api/src/index.ts`: `app.route("/api/embed/v1/admin/applications", embedAdminApplications)`. CORS via the existing global `cors` middleware (no per-route OPTIONS / `embedAdminApiHeaders` — that helper is gone and unneeded).

### Component 3 — api-client

No change. `admin.applications.transition` already builds `PATCH /api/embed/v1/admin/applications/:id` with Bearer via `adminEmbed`. It begins working once the route exists. The plan includes a verification step asserting the path matches.

## Data flow / auth

- Admin identity is **server-derived** from the verified Supabase JWT (`authenticateEmbedAdminRequest` → `{ orgId, profileId, role }`); the client never supplies orgId/actor. Only `admin`/`super_admin` pass (else 403).
- Every query in the core is scoped to `orgId`; an application in another org returns `not_found` (404).

## Error codes

`auth` (401/403 from helper), `invalid_json` (400), `validation` (400), `not_found` (404), `invalid_transition` (400), `capacity` (409), `internal` (500).

## Testing

**Core** (`packages/portal-data/src/applications/transition.test.ts`) — mock `db.transaction`/`tx` + `checkPlanLimit`:
- valid transition (e.g. pending→invite_sent with interviewer) → `{ ok:true, value:{status} }`.
- invalid transition (state machine reject) → `invalid_transition`.
- application not found (org-scoped miss) → `not_found`.
- approve at capacity (`checkPlanLimit` throws `PlanLimitError`) → `capacity`.
- approve without `agreesToPrinciples` → `invalid_transition` (canApprove guard).
- invite_sent with no interviewer available → `invalid_transition`.

**Embed route** (`services/api/src/routes/embed/admin/__tests__/applications.test.ts`) — mock `authenticateEmbedAdminRequest` + the core via `embedAdminApplications.request(...)`:
- 200 on `{ ok:true }`; 404/400/409/500 per Result code; 400 invalid body; 401/403 on auth error.

## ADR

Write `docs/decisions/NNN-embed-admin-shared-core.md`: records the pattern — deleted embed surfaces are re-homed by recovering their domain core into `@playa-os/portal-data` (Result-returning, `db`-injected, framework-agnostic); embed-REST (Hono) and tRPC both target it over time; this PR establishes the core + embed route while leaving tRPC's parallel impl in place (dedup deferred). Match the existing 001–026 ADR format; ship in the same PR.

## Rollout

1. This PR: core + embed route + tests + ADR.
2. Follow-up (tracked under PLA-702): member admin core + routes (sub-project 2); converge tRPC onto the shared core; wire status email/push via workers.
3. Then PLA-698 (annotations) builds on the now-existing `embed/admin` foundation.
