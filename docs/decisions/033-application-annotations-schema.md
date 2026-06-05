# 033 — Application annotations schema

**Status:** Accepted
**Date:** 2026-06-04
**PR:** #599

## Context

Tenant admin surfaces (e.g. BRC's `/admin/applications/[id]`) need to capture triage judgment: internal notes, quick tags, and a per-admin fit score. The `applications` model has no generic admin-annotation storage — existing jsonb columns like `interviewer_notes` and `interview_red_flags` are interview-stage artifacts (unstructured arrays, no per-entry author/timestamp) and are the wrong shape for a general triage surface. Annotations are application-domain data, so they belong in PlayaOS, reusable by any tenant via the embed admin API.

The embed/admin REST foundation was re-established in PLA-702 (#596/#597/#598 — ADR-032), so the annotation endpoints can now be built on it.

## Decision

Store annotations as two new tables plus a column — no single jsonb blob:

- **`application_notes`** (append-only): one row per authored note with `id`, `application_id`, `org_id`, `author_id`, `author_name`, `body`, `created_at`. Composite index `(application_id, org_id)` — the access pattern is always org-scoped application reads.
- **`application_scores`** (one per admin, upsert): `id`, `application_id`, `org_id`, `admin_id`, `admin_name`, `value` (1–5 CHECK), `updated_at`. `UNIQUE (application_id, admin_id)` enforces one-score-per-admin and makes `setScore` a clean `INSERT … ON CONFLICT DO UPDATE`. Composite index `(application_id, org_id)`.
- **`applications.tags text[] NOT NULL DEFAULT '{}'`** — freeform replace-set (one atomic UPDATE, tenant-owned vocabulary, no per-tag metadata).

Org-scoped **SELECT-only RLS** policies (mirroring `member_tags_select_org` from ADR-013) on both new tables. **All writes** through the embed administration routes use `dbAdmin` (service role), consistent with ADR-013's rule for webhooks, cron, embed routes, and system jobs.

The annotations domain logic lives in `@playa-os/portal-data` as `db`-injected, `Result`-returning helpers (ADR-032 pattern).

Identity is **server-derived**: `authorId`/`adminId` come from the admin JWT's `profileId`; `authorName`/`adminName` is a write-time snapshot from the JWT-resolved profile name (the `authenticateEmbedAdminRequest` helper was extended to return `name` in PLA-698, since it already fetches the profile row for the existence/role check).

`addNote` also writes an `application_audit_logs` row with `action: "note_added"` — the enum already supports this; the existing transition core already writes audit rows, so this adds a new action rather than new infrastructure.

## Alternatives Considered

### Alternative 1: Single `annotations jsonb` column on `applications`
- **Pros**: One read/write per app; the existing `interviewer_notes`/`custom_fields` jsonb columns set precedent.
- **Cons**: The per-admin **score upsert** — "remove this admin's old score, insert new" inside a jsonb blob — is race-prone under concurrent admin writes (read-modify-write clobbers a shared blob). There is no way to express `UNIQUE (application_id, admin_id)` inside a jsonb field, and the codebase has a history of atomically-correct queries surfacing as real bugs in this class of operation. Notes are append-only and tags are replace-set, which jsonb handles, but the score constraint alone pushes to normalized tables.
- **Why not**: The DB-level unique constraint is the simplest, most correct way to guarantee one-score-per-admin. A jsonb blob cannot provide it.

### Alternative 2: `application_tags` reference table (like `member_tags`)
- **Pros**: Consistent with the existing `member_tags` pattern; enables per-tag metadata.
- **Cons**: Tags here are freeform and tenant-owned; there is no shared vocabulary, no per-tag metadata, and no need for a separate table. A `text[]` column + one atomic UPDATE is simpler and matches the replace-set semantics exactly.
- **Why not**: The `member_tags` pattern serves admin-managed shared vocabularies; application tags are ad-hoc triage labels. The simpler form fits.

### Alternative 3: No `admin_name` on the score row (join through profiles at read time)
- **Pros**: Avoids a redundant name column; keeps the row clean.
- **Cons**: Scores outlast profile names (admins leave camps or change names between events); the snapshot at write time is the correct audit-friendly behavior — consistent with `transitionApplicationForOrg`'s audit log approach.
- **Why not**: Snapshotting is the intentional, simpler choice and matches how notes already capture `author_name`.

## Distinctness from legacy fields

`applications.interviewer_notes` (jsonb) and `applications.interview_red_flags` (jsonb) are interview-stage artifacts written by the portal interview flow. They are unstructured arrays with no per-entry author or timestamp and serve a different purpose. This PR does NOT migrate, touch, or repurpose them. The new tables are a separate concern and the ADR records the distinction.

## Consequences

- Two new tenant-scoped tables with RLS + a column on `applications` — a lightweight schema migration that auto-applies on merge.
- `dbAdmin` is used for annotation writes (embed admin route), matching the rest of the `embed/admin` surface.
- `note_added` audit entries are now actually written (the existing audit table enum already supported this; it simply had no writer).
- No change to tRPC or the apps/portal internal surfaces — this is embed-admin-REST only.
- BRC, and any tenant consuming the published api-client, can add annotations once the client is re-published with the new methods + types.
