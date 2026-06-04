# Member Admin Core + Embed Routes — Design

**Date:** 2026-06-04
**Status:** Approved (pending implementation)
**Issue:** PLA-702 (sub-project 2 of the admin-embed re-home). Follows sub-project 1 (#596) and ADR-032.

## Problem

PLA-489's admin member embed routes — `POST /api/embed/v1/admin/members` (create) and `PATCH /api/embed/v1/admin/members/[id]` (update / soft-deactivate) — were deleted in #574 and never migrated to `services/api`. Their domain core (`src/lib/members/admin.ts`: `createMemberForOrg`, `updateMemberForOrg`, `deactivateMemberForOrg`) was deleted too. `@playaos/api-client@0.2.0`'s `admin.members.create/update/deactivate` therefore 404.

This is the same situation as sub-project 1 (transition), and is resolved with the same pattern established in ADR-032.

## Goal

Recover the member admin core into `@playa-os/portal-data` and re-home the two embed routes onto it in `services/api`, restoring `admin.members.*`.

## Non-goals

- **Do NOT modify the tRPC `profiles` router** (its `create` is DB-only and differently shaped; convergence deferred — same stance as sub-project 1).
- **Do NOT modify `apps/portal`'s parallel `createMemberForOrg`** (in `admin/members/actions.ts`). Sharing it with the recovered core is a later cleanup.
- No hard-delete route (none existed; PATCH `status:"inactive"` is the only deactivation).
- No analytics (the deleted core's `track`/`EVENTS` calls are dropped, matching sub-project 1).

## Architecture

```
@playaos/api-client  admin.members.{create,update,deactivate}
        │  POST /api/embed/v1/admin/members        (create)
        │  PATCH /api/embed/v1/admin/members/:id   (update OR deactivate)
        ▼
services/api  routes/embed/admin/members.ts  (Hono)
        │  authenticateEmbedAdminRequest → Zod → core → Result→HTTP
        ▼
@playa-os/portal-data  members/admin.ts  {create,update,deactivate}MemberForOrg → MemberWriteResult
```

### Component 1 — shared core (recovered)

`packages/portal-data/src/members/admin.ts` — recovered verbatim from git `70cff88d:src/lib/members/admin.ts` (221 lines), with adaptations:
- **`db` injected** into each exported function's input (no module-level `@/lib/drizzle`). Use the same `Tx | { transaction: ... }` style as the transition core where a transaction is used; for non-transactional reads/writes accept the db handle directly.
- **Deps repointed:** `@playa-os/portal-data/contracts`, `@playa-os/portal-data/gates/plan-limits` (`checkPlanLimit`, `PlanLimitError`) — exist; `@playa-os/portal-infra/supabase/admin` (`buildSupabaseUserMetadata`, `isDuplicateSupabaseUserError`) and `@playa-os/portal-infra/supabase/server` (`createServiceClient`) — exist (already used by `apps/portal`); schema from `@playa-os/db/schema`.
- **Drop** the root `@/lib/analytics` (`track`/`EVENTS`) calls.

Exports (unchanged shapes):
- `MemberWriteErrorCode = "validation" | "not_found" | "conflict" | "plan_limit" | "internal"`
- `MemberWriteResult<T> = { ok: true; value: T } | { ok: false; code; error }`
- `createMemberForOrg(input: { db, orgId, actorProfileId, firstName, lastName, email, phone, role?, status? }) → MemberWriteResult<{ profileId }>` — plan-cap gate (`members`/`admins`), provisions a Supabase auth user via `createServiceClient().auth.admin.createUser`, inserts the org-scoped profile, rolls back the Supabase user on insert failure. `MemberConflict` (internal) → `conflict`; `PlanLimitError` → `plan_limit`.
- `updateMemberForOrg(input: { db, orgId, actorProfileId, profileId, firstName?, lastName?, phone? }) → MemberWriteResult<{ profileId }>` — org-scoped partial update; missing → `not_found`.
- `deactivateMemberForOrg(input: { db, orgId, actorProfileId, profileId }) → MemberWriteResult<{ profileId; status: "inactive" }>` — org-scoped soft-deactivate; missing → `not_found`.

The Supabase service client runs server-side only (services/api is Node runtime) — no client-bundle exposure.

### Component 2 — embed routes

`services/api/src/routes/embed/admin/members.ts` — Hono router `embedAdminMembers`, mounted `app.route("/api/embed/v1/admin/members", embedAdminMembers)`. Global CORS; auth via `authenticateEmbedAdminRequest(c.req.raw as unknown as NextRequest)`.

- **`POST /`**: Zod `{ firstName(min1), lastName(min1), email(email), phone?(nullable), role?("member"|"admin"|"super_admin"), status? }` → `createMemberForOrg` → 201 `{ profileId }`. Map: `validation`→400, `conflict`→409, `plan_limit`→**402**, `internal`→500.
- **`PATCH /:id`**: Zod `{ firstName?(min1), lastName?(min1), phone?(nullable), status?: literal "inactive" }`. If `status === "inactive"` → `deactivateMemberForOrg` → 200 `{ profileId, status: "inactive" }`; else → `updateMemberForOrg` → 200 `{ profileId }`. Map: `not_found`→404, `validation`→400, `internal`→500.

(`db` from `@playa-os/db/client` is passed into the core.)

### Component 3 — api-client

No change. `admin.members.create` (POST `/admin/members`), `admin.members.update`/`deactivate` (PATCH `/admin/members/:id`) already build the matching paths; they start working once the routes exist. Plan includes a path-match verification.

## Auth / multi-tenancy

Admin identity is server-derived from the verified Supabase JWT (`authenticateEmbedAdminRequest` → `{ orgId, profileId, role }`; non-admin → 403). Every core query is org-scoped; a member in another org returns `not_found` (404). No PII echoed — responses return only `profileId` (+ `status` on deactivate).

## Error codes

`auth` (401/403), `invalid_json` (400), `validation` (400), `not_found` (404), `conflict` (409), `plan_limit` (402), `internal` (500).

## Testing

**Core** (`packages/portal-data/src/members/admin.test.ts`) — mock `@playa-os/portal-infra/supabase/server` (`createServiceClient` → fake `auth.admin.createUser/deleteUser`), `checkPlanLimit`, and `db`:
- create happy path → `{ ok:true, value:{ profileId } }` (asserts a Supabase user was created + profile inserted).
- create at plan limit (`checkPlanLimit` throws `PlanLimitError`) → `plan_limit`.
- create duplicate (insert raises conflict / `isDuplicateSupabaseUserError`) → `conflict` **and** the provisioned Supabase user is rolled back (`deleteUser` called).
- update missing member → `not_found`; update happy path → `{ profileId }`.
- deactivate missing → `not_found`; deactivate happy → `{ profileId, status:"inactive" }`.

**Routes** (`services/api/src/routes/embed/admin/__tests__/members.test.ts`) — mock `authenticateEmbedAdminRequest` + the core, via `embedAdminMembers.request(...)`:
- POST 201; 400 validation; 409 conflict; 402 plan_limit; 401/403 auth.
- PATCH update 200; PATCH `status:"inactive"` 200 `{status:"inactive"}` (routes to deactivate); 404 not_found; 400 invalid body.

## Rollout

1. This PR: member core + embed routes + tests.
2. Remaining under PLA-702: converge tRPC + apps/portal onto the shared member core; wire any member notifications. Then PLA-698 (annotations).

(No new ADR — ADR-032 already covers the pattern; reference it.)
