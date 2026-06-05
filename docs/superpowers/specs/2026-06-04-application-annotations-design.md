# Admin Annotations API for Applications — Design

**Date:** 2026-06-04
**Status:** Approved (pending implementation)
**Issue:** PLA-698. Built on the `embed/admin` foundation from PLA-702 (#596/#597/#598) + ADR-032.

## Problem

Tenant admin surfaces (e.g. BRC's `/admin/applications/[id]`) need to capture triage judgment — internal notes, quick tags, a per-admin fit score. The `applications` model has no place for admin annotations (`custom_fields` is create-only; the only mutation is the status transition). Annotations are application-domain data, so they belong in PlayaOS, reusable by any tenant surface via the admin embed API.

## Goal

Add an admin-scoped annotations API: per-application notes (append-only), tags (replace-set), and per-admin scores (upsert), exposed via the `embed/admin` REST surface and `@playaos/api-client`.

## Non-goals

- Phase-2 batch read (`listAnnotations` → `Map<appId, annotations>` for list views) — deferred (per the issue).
- tRPC/apps-portal surfaces — this is embed-REST only (consumed by external tenant dashboards).
- No edit/delete of notes (append-only/immutable, per the issue).

## Data model (schema migration)

Migration `supabase/migrations/<ts>_pla_698_application_annotations.sql`:

**`application_notes`** (append-only):
- `id uuid pk default gen_random_uuid()`, `application_id uuid not null` (FK → applications.id), `org_id uuid not null` (FK → organizations.id), `author_id uuid not null`, `author_name text`, `body text not null`, `created_at timestamptz default now()`.
- Composite index `(application_id, org_id)` — the access pattern is always `WHERE application_id = ? AND org_id = ?` (no separate single-column indexes).

**`application_scores`** (one per admin, upsert):
- `id uuid pk default gen_random_uuid()`, `application_id uuid not null` (FK), `org_id uuid not null` (FK), `admin_id uuid not null`, `admin_name text`, `value smallint not null check (value between 1 and 5)`, `updated_at timestamptz default now()`.
- **`unique (application_id, admin_id)`** — the constraint that makes `setScore` a clean DB upsert and enforces one-per-admin. (Its index already covers `application_id` lookups — no separate `(application_id)` index.)
- Composite index `(application_id, org_id)`.

**`applications.tags text[] not null default '{}'`** — replace-set (one atomic UPDATE; arbitrary strings, tenant owns the vocabulary).

**RLS:** both new tables get `ENABLE ROW LEVEL SECURITY` + an org-scoped SELECT policy mirroring `member_tags_select_org`:
```sql
CREATE POLICY <table>_select_org ON <table> FOR SELECT TO authenticated USING (org_id = public.current_org_id());
```
No write policies — writes flow through `dbAdmin` (service role) from the embed route, consistent with ADR-013.

After applying: `pnpm db:pull` + post-pull fixes (re-add the `pgPolicy(...select_org)` to the new tables in the Drizzle schema if pulled differently; ensure `tags` becomes `text("tags").array().notNull().default([])`). Then `pnpm build:packages`.

**Relationship to existing fields (do not conflate):** `applications.interviewer_notes` (jsonb) and `applications.interview_red_flags` (jsonb) already exist — but they are the *interview-stage* artifacts written by the portal interview flow (unstructured arrays, no per-entry author/timestamp). `application_notes` is a distinct concern: structured, authored, timestamped admin annotations for the generic triage surface. This PR does NOT migrate or touch the legacy interview fields; ADR-033 records the distinction so the two don't get conflated later.

## Architecture

Reuses the ADR-032 pattern: a `db`-injected, `Result`-returning core in `portal-data`; a Hono router on the `embed/admin` foundation.

### Component 1 — core

`packages/portal-data/src/applications/annotations.ts`:

Each write folds the org-scoped application-existence check **into the mutation** (no separate SELECT round-trip): the mutation is gated on the application existing in the org, and "zero rows affected" → `not_found`.

- `getAnnotations(input: { db; orgId; applicationId }) → Result<ApplicationAnnotations>` — the three reads (notes by `created_at`; the `applications.tags` array + existence gate; scores) are independent, so run them with `Promise.all`. The tags read doubles as the existence check: application missing in org → `not_found`.
- `addNote(input: { db; orgId; applicationId; authorId; authorName; body }) → Result<Note>` — `INSERT INTO application_notes (…) SELECT … WHERE EXISTS (org-scoped application)` (or CTE-gated); zero rows → `not_found`. Also inserts an `application_audit_logs` row with `action: "note_added"` (the audit enum already includes it; mirrors how `transitionApplicationForOrg` writes audit rows). Returns the note.
- `setTags(input: { db; orgId; applicationId; tags: string[] }) → Result<string[]>` — `UPDATE applications SET tags = $tags WHERE id = $applicationId AND org_id = $orgId RETURNING tags`; no row → `not_found`. Single round-trip.
- `setScore(input: { db; orgId; applicationId; adminId; adminName; value }) → Result<Score>` — CTE-gated `INSERT INTO application_scores … SELECT … FROM (org-scoped application) ON CONFLICT (application_id, admin_id) DO UPDATE SET value, admin_name, updated_at RETURNING …`; zero rows → `not_found`. Single round-trip.

Types (also exported from api-client):
```ts
interface Note  { id: string; authorId: string; authorName: string | null; body: string; createdAt: string }
interface Score { adminId: string; adminName: string | null; value: number; updatedAt: string }
interface ApplicationAnnotations { notes: Note[]; tags: string[]; scores: Score[] }
```
Error codes: `not_found` (404), `validation` (400, e.g. value out of 1–5), `internal` (500, generic message + `logError` — no raw error leakage, per the #598 fix).

### Component 2 — embed routes

The annotation routes are added **directly to the existing `embedAdminApplications` router** (`services/api/src/routes/embed/admin/applications.ts`) — not a second router mounted at the same base path. The transition route owns `PATCH /:id`; the annotation routes own the `/:id/*` sub-paths, so there is no collision within the one router and no dependency on Hono mount-merge ordering. `index.ts` keeps its single `app.route("/api/embed/v1/admin/applications", embedAdminApplications)` mount. The annotation handlers may live in their own file (`admin/applications-annotations.ts`) and be registered onto the shared router instance, but the exported, mounted symbol stays one.

Routes: `GET /:id/annotations`, `POST /:id/notes`, `PUT /:id/tags`, `PUT /:id/scores`.

Each route: `authenticateEmbedAdminRequest(c.req.raw as unknown as NextRequest)` → (for writes) Zod-validate body → identity is server-derived (`authorId/adminId = auth.profileId`; snapshot name = `auth.name`). **`authenticateEmbedAdminRequest` is extended to return the admin's `name`** — it already fetches the profile row for the existence/role check, so adding `name` to its `columns` + the success result is a one-field, additive change (existing applications/members admin callers ignore it) that eliminates a per-write `profiles` round-trip. Then call the core with `dbAdmin` → map `Result` → HTTP.

- `GET /:id/annotations` → 200 `ApplicationAnnotations`.
- `POST /:id/notes` — body `{ body: string (min 1) }` → 201 `Note`.
- `PUT /:id/tags` — body `{ tags: string[] }` → 200 `string[]`.
- `PUT /:id/scores` — body `{ value: number (int 1–5) }` → 200 `Score`.
- Errors: `not_found` 404, `validation` 400, auth 401/403, internal 500.

Identity is **server-derived** — `authorName`/`adminName` snapshotted from the verified profile at write time; the client never supplies author/admin id or name.

### Component 3 — api-client

`@playaos/api-client`: add to `admin.applications`:
- `getAnnotations(id, { accessToken })` → `ApplicationAnnotations`
- `addNote(id, { body }, { accessToken })` → `Note`
- `setTags(id, { tags }, { accessToken })` → `string[]`
- `setScore(id, { value }, { accessToken })` → `Score`

Writes reuse the existing `adminEmbed` (POST/PATCH) helper; the GET needs a small new `adminEmbedGet<T>(url, accessToken, signal?)` helper (`fetch` + `Authorization: Bearer`, no body) — `adminEmbed` is POST/PATCH-only. Export `ApplicationAnnotations`, `Note` (as `ApplicationNote` to avoid name clashes), `Score` (`ApplicationScore`) types. A version bump + publish is a separate release task (like PLA-699).

## Auth / multi-tenancy

Admin-only (`authenticateEmbedAdminRequest` → admin/super_admin else 403). Every core query is org-scoped; an application in another org → `not_found`. Identity server-derived (no spoofed authorship). No PII beyond the annotation author/admin names the admins themselves created.

## Testing

- **Core** (`annotations.test.ts`): getAnnotations assembles notes/tags/scores + not_found; addNote inserts (+ writes the `note_added` audit row) + not_found; setTags replaces + not_found; setScore inserts-then-upserts (assert ON CONFLICT path) + value validation; internal errors return generic message.
- **Routes** (the existing `admin/__tests__/applications.test.ts` or a sibling): each endpoint happy path + Result→HTTP mapping + auth 403 + body validation 400; identity derived from `auth` (client-supplied author/admin ignored).
- **Auth helper:** a test asserting `authenticateEmbedAdminRequest` now returns `name` (and existing callers are unaffected).
- **api-client**: the 4 new methods build correct paths + Bearer headers.

## ADR

`docs/decisions/033-application-annotations-schema.md`: new tables (`application_notes` append-only, `application_scores` with `unique(application_id, admin_id)` for per-admin upsert), `tags text[]` on applications, org-scoped SELECT RLS + service-role writes (ADR-013). Records: (a) why normalized tables over a single `annotations jsonb` blob (the per-admin score upsert needs a DB unique constraint; concurrent admins must not clobber a shared blob); (b) why these are distinct from the legacy `applications.interviewer_notes` / `interview_red_flags` jsonb (interview-stage, unstructured — left untouched); (c) why `tags` is a freeform `text[]` rather than a `member_tags`-style reference table (tenant-owned vocabulary, no per-tag metadata).

## Rollout

1. This PR: migration + RLS + db:pull, core, routes, api-client methods/types, ADR, tests.
2. Follow-up: publish api-client; Phase-2 batch `listAnnotations`. Then BRC consumes `admin.applications.*` annotations.
