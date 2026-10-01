# Waffles tenant merge — Phase 2 decomposition (PLA-1169)

**Status**: proposed · awaiting review before implementation
**Date**: 2026-10-01
**Inputs**: [ADR-085](../decisions/085-waffles-consumes-the-public-api.md), [ADR-086](../decisions/086-api-member-token-alongside-org-key.md), [ADR-087](../decisions/087-authenticated-writes-move-to-api-v1.md), [ADR-095](../decisions/095-waffles-playaos-facade.md), [waffles-api-coverage.md](waffles-api-coverage.md), [waffles-phase-1-closure.md](waffles-phase-1-closure.md)

Phase 2 builds waffles-admin's PlayaOS backend facade and swaps the app off its Supabase client,
domain by domain. The work lives in the **`feeling-mindful/waffles-admin`** repo — this doc is the
plan for that repo, kept here with the rest of the migration planning.

## Preconditions (all green)

The playa-os side is complete. Every Phase 1 gap is landed, and the facade shape is settled:

- **Reads**: every admin + member read Waffles needs is on `/api/v1` ([coverage](waffles-api-coverage.md) "Served").
- **Writes**: ADR-087 moved the whole `/api/embed/v1/admin/*` tree and the member writes onto
  `/api/v1` (PLA-1203). One credential pair — org key in `Authorization`, member JWT in
  `X-PlayaOS-Member-Token`.
- **Member scoping**: `requireMember(c)` shipped (PLA-1195); `GET /members/me` + `client.withMember(token)`.
- **Facade shape**: [ADR-095](../decisions/095-waffles-playaos-facade.md) — domain operations,
  `legacy` + `playaos` impls, member-bound factory, quarantined `system.ts`, global flag.
- **Facade skeleton + `session` domain**: in flight under PLA-1188 / PLA-1189 (In Review).

## Facade shape (recap, from ADR-095)

- `src/lib/playaos/<domain>.ts` — one module per domain, two implementations each.
- `getPlayaos(memberToken)` — builds `client.withMember(token)`; **no** member-less path in request code.
- `src/lib/playaos/system.ts` — `getSystemClient()` for cron/webhooks only, fenced by an import-guard test.
- `PLAYAOS_BACKEND=legacy|playaos` (default `legacy`), flipped once at Phase 5; `PLAYAOS_BACKEND__<DOMAIN>` local-only.
- First domain proven through the seam: `session` → `GET /members/me`.

## Swap waves

Each wave lands as one or more PRs in waffles-admin. A wave is **done** when: the domain's call
sites are swapped onto the facade, both `legacy` and `playaos` impls are covered by tests (API
mocked at the `@playaos/api-client` boundary), and the `playaos` impl is proven against the Phase 3
rehearsal snapshot once that exists (PLA-1170). No visual or CSS change in this phase.

### Wave 0 — facade skeleton + session (already in flight, PLA-1188/1189)

Barrel, `resolveBackend()`, `getPlayaos()`, quarantined `system.ts` + import-guard test, and the
`session` domain (`getCurrentMember()` over `GET /members/me`).

**Gate**: the import-guard test fails if any non-cron/webhook file imports `system.ts`.

### Wave 1 — read-only reads ("member dashboard + admin members read-only green")

Swap the **read** half of each domain in dependency order. Reads first because they are lower-risk
and prove the seam before any write touches the two-credential path.

| # | Domain | Endpoints (playaos impl) |
|---|---|---|
| 1 | `members` | `GET /members`, `GET /members/{id}` (directory summary is org-level; the full `{id}` profile is member-scoped) |
| 2 | `applications` | `GET /applications`, `GET /applications/{id}` |
| 3 | `dues` / `payments` | `GET /dues`, `GET /payments`, `GET /payments/{id}` |
| 4 | `org` | `GET /org` (settings/features/branding/important-dates) |
| 5 | `contacts` · `audit` · `bookkeeping`/`budget` · `logistics` · `reports` · `export` | `GET /contacts`; `GET /audit/{application,email,webhook}-logs`; `GET /bookkeeping/summary`, `GET /budget/items`; `GET /logistics/{summary,headcount,unsure-dates}`; `GET /reports/dashboard`; `GET /export/{members,shifts}` |
| 6 | `onboarding` | `GET /onboarding/checklist`, `GET /onboarding/progress` |
| 7 | `shifts` · `shelters` · `bikes` · `tags` · `tickets` · `scholarships` · `meetings` · `documents` · `packing` | read endpoints only (`GET /shifts`, `/shelters`, `/bikes`, `/tags`, `/tickets`, `/scholarships`, `/meetings`, `/documents`, `/packing`, …) |

**Gate**: `PLAYAOS_BACKEND=playaos` boots; `session` resolves; member dashboard and admin members
read-only are green against the rehearsal snapshot. This is the PLA-1169 AC "read-only green"
milestone. Two shape checks first: headcount cuts (dietary / t-shirt / build-week) off
`GET /logistics/headcount`, and the four Waffles report pages vs the single `GET /reports/dashboard` rollup.

### Wave 2 — member writes (member-scoped, `withMember`)

The self-service surface. Each write is member-scoped by construction — `requireMember` + the
acting member's own id, no admin id to get wrong.

| # | Domain | Endpoints |
|---|---|---|
| 1 | `shelters` social flow | `POST /shelters/{shelterId}/join`, `POST /shelters/{shelterId}/invites`, `DELETE /shelter-assignments/{assignmentId}`, `PUT /shelter-assignments/{assignmentId}/response` |
| 2 | `packing` personal layer | `GET /packing` (resolved list), `PUT /packing/items/status` (slug in body), `POST/PATCH/DELETE /packing/personal-items` |
| 3 | `documents` sign | `POST /members/documents/{id}/sign`, `GET /members/documents/{id}/download-url` |
| 4 | `onboarding` completion | `PUT /onboarding/progress/{itemId}` |
| 5 | `bikes` | `POST /members/bikes/interest`, `GET /members/bikes/status`, `DELETE /members/bikes/{rentalId}`; DustJunkie `GET/POST /bike-rentals/*` |
| 6 | `referrals` · `notifications` · `preferences` · `devices` | `POST /members/referrals`; `PUT /notifications/seen`; `GET/PATCH /members/me/preferences`; `GET/POST/DELETE /members/devices` |
| 7 | `checkins` | list, `POST /checkins`, `POST /checkins/{id}/checkout` |
| 8 | `profile photo` (presigned) | `POST /members/me/photo/upload-url` → client PUT → `POST /members/me/photo` |

**Gate**: every member write round-trips with a member token; no member-scoped call falls back to
org-key-only (the facade cannot even be built without a token).

### Wave 3 — admin writes (org key + member token, role-gated)

Admin mutations, gated by `requireMember(c).role` (super_admin/admin). Swap in the same order the
read waves followed so each domain finishes before the next starts.

| # | Domain | Endpoints |
|---|---|---|
| 1 | `members` | `POST /members`, `PATCH /members/{id}` (deactivation is the status `PATCH` — no `DELETE`) |
| 2 | `applications` | transitions / notes / tags / scores |
| 3 | `dues` | `POST`/`PATCH /dues` |
| 4 | `shifts` | `POST /shifts`, `PATCH`/`DELETE /shifts/{id}`, publish/unpublish, `POST /shifts/{id}/assign`, roster |
| 5 | `announcements` / `emails` | `POST /announcements/send`; `GET /email/templates`, `POST /email/templates/{id}/preview`, `GET /email/retries` |
| 6 | `meetings` · `scholarships` · `tickets` · `vehicle-passes` | the G11 write endpoints (`POST`/`DELETE /meetings`, `POST`/`PATCH`/`DELETE /scholarships`, `PATCH /tickets/{id}`, `PATCH /vehicle-passes/{id}`) |
| 7 | `org` settings | `PATCH /org` (audit which settings the old embed-admin `PATCH` covered) |
| 8 | `bikes` fleet | `POST /bikes`, `PATCH /bikes/{id}`, `POST /bikes/{id}/assign` |

**Gate**: every admin write is role-gated; the org-key-only `system.ts` client stays unreachable
from request code (import-guard still green).

### Wave 4 — out-of-facade rows + cutover checks

These are not domain swaps; they are the "explicit checklist row" items from PLA-1169's AC 4.

| Row | Plan |
|---|---|
| Realtime (G12) | interval refresh on `playaos` until `/api/v1` realtime is wired — do **not** build a second realtime mechanism |
| Storage (G7 admin photo jobs) | resolved via `/api/v1/photo-exports` (PLA-1217) |
| Auth | delegated `auth.playaos.app` login (PLA-1178) — already in place |
| RPCs | become v1 operations or jobs; the consent `lookup_oauth_authorization` dropped with `/oauth/consent` (PLA-1181) |
| SheetDB export | ported (PLA-1187); trigger + `org_integrations` seed wait on Phase 3 (PLA-1170) |

## Rows still lacking a `/api/v1` endpoint (deferred — do not block Phase 2, but track)

From [waffles-phase-1-closure.md](waffles-phase-1-closure.md) "needs Nick's initials":

| Row | Status |
|---|---|
| SMS phone verification | PLA-1272 (In Review — provider decision; flow is off today) |
| Gates | portal-only; do **not** port a second gating mechanism (PLA-1198 defer) |
| Account deletion / member account | no `/api/v1` equivalent — deferred |
| Member RV fees (`rv_dues_payer`) | no v1 surface — deferred |
| Google contacts sync (G15) | portal-only — per-person OAuth, not exposed |
| Camp List removal | PLA-1210 (cutover) |
| crons shim / delete | PLA-1219 (cutover) |

Each of these is an explicit `n/a` or deferred row in the facade, **never** a silent fallback to
the old database (ADR-095 consequence: "out of the facade: explicit checklist rows").

## Cross-cutting risks to watch per wave

1. **Chattiness / N+1** (ADR-085 §3, ADR-095): server-rendered pages now round-trip per data need.
   Each swapped domain needs an N+1 audit — batch reads that were one Drizzle query into one
   `GET`, or accept the storm consciously and record it.
2. **Two implementations drift** (ADR-095): `legacy` must stay exercised until its call sites are
   gone; tests cover both halves or the `legacy` path silently rots under `PLAYAOS_BACKEND=playaos`.
3. **Credential split is settled** (ADR-086/087): one pair everywhere except the public flows
   (application submit, waiver sign, `/schedule/{token}` booking) that stay on their own contract.
   No per-operation credential map is needed anymore.
4. **Rehearsal ids differ** (ADR-095): the two DBs hold different ids until Phase 3; per-domain
   overrides are local/rehearsal-only and throw in production.

## Definition of done (Phase 2)

Mirrors PLA-1169 acceptance criteria:

- [ ] `src/lib/playaos/` facade + single `PLAYAOS_BACKEND` flag; per-domain overrides refused in production
- [ ] Domains swapped in wave order: session, members, applications, dues, shelters, shifts, bikes, packing, documents, reports/export
- [ ] Each swapped domain: tests with the API mocked at the `@playaos/api-client` boundary + rehearsal-snapshot run
- [ ] `system.ts` unreachable from request code (import-guard test)
- [ ] Realtime / storage / RPC / auth rows listed with endpoint or blocking ticket
- [ ] `PLAYAOS_BACKEND=playaos` boots against the rehearsal snapshot; login works; member dashboard + admin members read-only green
- [ ] No visual or CSS changes

## Related

- [ADR-095: waffles-admin's PlayaOS backend facade](../decisions/095-waffles-playaos-facade.md)
- [Waffles ↔ PlayaOS API coverage](waffles-api-coverage.md)
- [Waffles ↔ PlayaOS feature freeze](waffles-feature-freeze.md)
- [Waffles tenant merge — Phase 1 closure](waffles-phase-1-closure.md)
