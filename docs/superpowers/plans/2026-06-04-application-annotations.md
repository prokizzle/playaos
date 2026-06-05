# Admin Annotations API Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add an admin-scoped annotations API (notes/tags/scores) for applications, exposed via the `embed/admin` REST surface and `@playaos/api-client` (PLA-698).

**Architecture:** New `application_notes` + `application_scores` tables (+ `applications.tags text[]`) with org-scoped SELECT RLS; a `db`-injected, `Result`-returning core in `@playa-os/portal-data`; four routes added to the existing `embedAdminApplications` Hono router; api-client methods. tRPC, apps/portal, and the legacy `interviewer_notes`/`interview_red_flags` fields are untouched.

**Tech Stack:** Supabase Postgres + Drizzle, Hono, Zod, Vitest, `@playaos/api-client`.

**Spec:** `docs/superpowers/specs/2026-06-04-application-annotations-design.md`

> **Git rule for all tasks:** stay on branch `pla-698-application-annotations`; never detach HEAD; `git add` + `git commit` only; no Co-Authored-By lines.

---

## File Structure

- **Create** `supabase/migrations/<ts>_pla_698_application_annotations.sql` — schema + RLS.
- **Modify** `packages/db/src/schema/schema.ts` — add `applicationNotes`, `applicationScores` tables (+ RLS policies) and `tags` column on `applications` (hand-added to match the migration so code compiles without a live `db:pull`).
- **Create** `packages/portal-data/src/applications/annotations.ts` — core (`getAnnotations`/`addNote`/`setTags`/`setScore` + types).
- **Create** `packages/portal-data/src/applications/annotations.test.ts` — core tests.
- **Modify** `packages/portal-infra/src/embed/auth.ts` — `authenticateEmbedAdminRequest` returns `name`.
- **Modify** `services/api/src/routes/embed/admin/applications.ts` — register the 4 annotation routes on the existing `embedAdminApplications` router.
- **Modify** `services/api/src/routes/embed/admin/__tests__/applications.test.ts` — annotation route tests.
- **Modify** `packages/api-client/src/{client.ts,types.ts,index.ts}` + `client.test.ts` — methods, `adminEmbedGet`, types.
- **Create** `docs/decisions/033-application-annotations-schema.md` — ADR.

### Reference facts (verified)
- RLS policy shape (mirror `member_tags_select_org`): `CREATE POLICY <t>_select_org ON public.<t> FOR SELECT TO authenticated USING (org_id = public.current_org_id());`
- Audit insert shape (from `transitionApplicationForOrg`): `db.insert(applicationAuditLogs).values({ applicationId, actorUserId, action, details, orgId })`. `application_audit_logs` already permits `action: "note_added"`.
- `authenticateEmbedAdminRequest` (in `packages/portal-infra/src/embed/auth.ts`) currently selects `columns: { id: true }` and returns `{ orgId, profileId, supabaseUserId, role, error: null }`.
- api-client `adminEmbed(method, url, accessToken, body, signal?)` is POST/PATCH-only; `buildEmbedUrl(base, path)` → `/api/embed/v1` + path.
- Drizzle db type for the core: `PostgresJsDatabase<DbSchema>` (`DbSchema` from `@playa-os/db/client`); `Tx` from `@playa-os/portal-data/gates/plan-limits` if a transaction is needed.

---

## Task 1: Migration + Drizzle schema

**Files:**
- Create: `supabase/migrations/<ts>_pla_698_application_annotations.sql`
- Modify: `packages/db/src/schema/schema.ts`

- [ ] **Step 1: Create the migration file**

Run `supabase migration new pla_698_application_annotations` (gives a timestamped file). Put this SQL in it:

```sql
-- PLA-698: admin annotations for applications — notes, tags, per-admin scores.

ALTER TABLE public.applications
  ADD COLUMN IF NOT EXISTS tags text[] NOT NULL DEFAULT '{}';

CREATE TABLE IF NOT EXISTS public.application_notes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  application_id uuid NOT NULL REFERENCES public.applications(id) ON DELETE CASCADE,
  org_id uuid NOT NULL REFERENCES public.organizations(id),
  author_id uuid NOT NULL,
  author_name text,
  body text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_application_notes_app_org
  ON public.application_notes (application_id, org_id);

CREATE TABLE IF NOT EXISTS public.application_scores (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  application_id uuid NOT NULL REFERENCES public.applications(id) ON DELETE CASCADE,
  org_id uuid NOT NULL REFERENCES public.organizations(id),
  admin_id uuid NOT NULL,
  admin_name text,
  value smallint NOT NULL CHECK (value BETWEEN 1 AND 5),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT application_scores_app_admin_key UNIQUE (application_id, admin_id)
);
CREATE INDEX IF NOT EXISTS idx_application_scores_app_org
  ON public.application_scores (application_id, org_id);

ALTER TABLE public.application_notes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.application_scores ENABLE ROW LEVEL SECURITY;

CREATE POLICY application_notes_select_org ON public.application_notes
  FOR SELECT TO authenticated USING (org_id = public.current_org_id());
CREATE POLICY application_scores_select_org ON public.application_scores
  FOR SELECT TO authenticated USING (org_id = public.current_org_id());
```

- [ ] **Step 2: Add the Drizzle schema (hand-matched to the migration)**

In `packages/db/src/schema/schema.ts`: (a) add `tags` to the `applications` pgTable column list:
```ts
  tags: text("tags").array().notNull().default([]),
```
(b) Add two new tables near the other application-related tables. Match the existing pgTable style in the file (look at `applicationAuditLogs`/`memberTags` for the index + pgPolicy + FK syntax):
```ts
export const applicationNotes = pgTable(
  "application_notes",
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    applicationId: uuid("application_id").notNull(),
    orgId: uuid("org_id").notNull(),
    authorId: uuid("author_id").notNull(),
    authorName: text("author_name"),
    body: text().notNull(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
  },
  (table) => [
    index("idx_application_notes_app_org").using(
      "btree",
      table.applicationId.asc().nullsLast().op("uuid_ops"),
      table.orgId.asc().nullsLast().op("uuid_ops"),
    ),
    foreignKey({ columns: [table.applicationId], foreignColumns: [applications.id], name: "application_notes_application_id_fkey" }).onDelete("cascade"),
    foreignKey({ columns: [table.orgId], foreignColumns: [organizations.id], name: "application_notes_org_id_fkey" }),
    pgPolicy("application_notes_select_org", { as: "permissive", for: "select", to: ["authenticated"], using: sql`(org_id = current_org_id())` }),
  ],
);

export const applicationScores = pgTable(
  "application_scores",
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    applicationId: uuid("application_id").notNull(),
    orgId: uuid("org_id").notNull(),
    adminId: uuid("admin_id").notNull(),
    adminName: text("admin_name"),
    value: smallint().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
  },
  (table) => [
    index("idx_application_scores_app_org").using(
      "btree",
      table.applicationId.asc().nullsLast().op("uuid_ops"),
      table.orgId.asc().nullsLast().op("uuid_ops"),
    ),
    unique("application_scores_app_admin_key").on(table.applicationId, table.adminId),
    foreignKey({ columns: [table.applicationId], foreignColumns: [applications.id], name: "application_scores_application_id_fkey" }).onDelete("cascade"),
    foreignKey({ columns: [table.orgId], foreignColumns: [organizations.id], name: "application_scores_org_id_fkey" }),
    pgPolicy("application_scores_select_org", { as: "permissive", for: "select", to: ["authenticated"], using: sql`(org_id = current_org_id())` }),
  ],
);
```
Ensure `smallint`, `index`, `unique`, `foreignKey`, `pgPolicy`, `sql` are imported at the top of `schema.ts` (most already are; add `smallint` from `drizzle-orm/pg-core` if missing). The `value` CHECK (1–5) is enforced by the DB + the core's Zod; Drizzle's `smallint()` need not model the check.

- [ ] **Step 3: Build the db package types**

Run: `pnpm --filter @playa-os/db build 2>&1 | tail -5`
Expected: success (or "no build script" — then run `pnpm --filter @playa-os/db exec tsc --noEmit` to confirm schema.ts compiles). Fix any import/syntax errors.

- [ ] **Step 4: Commit**

```bash
git add supabase/migrations/ packages/db/src/schema/schema.ts
git commit -m "feat(db): application annotations schema — notes/scores tables + tags column (PLA-698)"
```

> Note: `pnpm db:pull` against the live DB (to reconcile the generated schema) happens on merge / by the maintainer. The hand-added Drizzle definitions above let the code compile and tests run now; they intentionally mirror the migration exactly.

---

## Task 2: Extend `authenticateEmbedAdminRequest` to return `name`

**Files:**
- Modify: `packages/portal-infra/src/embed/auth.ts`

- [ ] **Step 1: Read the current function + result type**

Read `authenticateEmbedAdminRequest` and `EmbedAdminAuthResult` in `packages/portal-infra/src/embed/auth.ts`.

- [ ] **Step 2: Add `name` to the success result type and the profile select**

In the `EmbedAdminAuthResult` success branch add `name: string | null;`. In the function, change the profile lookup `columns: { id: true }` → `columns: { id: true, name: true }`, and add `name: profile.name` to the returned success object. The failure branch gets `name: null` (add it to the failure factory if there is one).

- [ ] **Step 3: Typecheck**

Run: `pnpm --filter @playa-os/portal-infra exec tsc --noEmit -p tsconfig.json 2>&1 | head -20`
Expected: no new errors. (Existing `applications`/`members` admin routes destructure specific fields and ignore `name` — unaffected.)

- [ ] **Step 4: Commit**

```bash
git add packages/portal-infra/src/embed/auth.ts
git commit -m "feat(embed-auth): return admin name from authenticateEmbedAdminRequest (PLA-698)"
```

---

## Task 3: Annotations core + tests

**Files:**
- Create: `packages/portal-data/src/applications/annotations.ts`
- Create: `packages/portal-data/src/applications/annotations.test.ts`

- [ ] **Step 1: Write the core**

Create `packages/portal-data/src/applications/annotations.ts`:

```ts
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";

import type { DbSchema } from "@playa-os/db/client";
import { applicationAuditLogs, applicationNotes, applicationScores, applications } from "@playa-os/db/schema";
import { logError } from "@playa-os/portal-infra/errors/logger";
import { and, eq, sql } from "drizzle-orm";

type Db = PostgresJsDatabase<DbSchema>;

export interface ApplicationNote {
  id: string;
  authorId: string;
  authorName: string | null;
  body: string;
  createdAt: string;
}
export interface ApplicationScore {
  adminId: string;
  adminName: string | null;
  value: number;
  updatedAt: string;
}
export interface ApplicationAnnotations {
  notes: ApplicationNote[];
  tags: string[];
  scores: ApplicationScore[];
}

export type AnnotationErrorCode = "not_found" | "validation" | "internal";
export type AnnotationResult<T> = { ok: true; value: T } | { ok: false; code: AnnotationErrorCode; error: string };

export async function getAnnotations(input: {
  db: Db;
  orgId: string;
  applicationId: string;
}): Promise<AnnotationResult<ApplicationAnnotations>> {
  const { db, orgId, applicationId } = input;
  try {
    const [appRows, noteRows, scoreRows] = await Promise.all([
      db
        .select({ tags: applications.tags })
        .from(applications)
        .where(and(eq(applications.id, applicationId), eq(applications.orgId, orgId))),
      db
        .select({
          id: applicationNotes.id,
          authorId: applicationNotes.authorId,
          authorName: applicationNotes.authorName,
          body: applicationNotes.body,
          createdAt: applicationNotes.createdAt,
        })
        .from(applicationNotes)
        .where(and(eq(applicationNotes.applicationId, applicationId), eq(applicationNotes.orgId, orgId)))
        .orderBy(applicationNotes.createdAt),
      db
        .select({
          adminId: applicationScores.adminId,
          adminName: applicationScores.adminName,
          value: applicationScores.value,
          updatedAt: applicationScores.updatedAt,
        })
        .from(applicationScores)
        .where(and(eq(applicationScores.applicationId, applicationId), eq(applicationScores.orgId, orgId))),
    ]);

    const app = appRows[0];
    if (!app) return { ok: false, code: "not_found", error: "Application not found" };

    return {
      ok: true,
      value: {
        tags: app.tags ?? [],
        notes: noteRows as ApplicationNote[],
        scores: scoreRows as ApplicationScore[],
      },
    };
  } catch (err) {
    logError(err, { action: "applications/annotations/getAnnotations", extra: { orgId, applicationId } });
    return { ok: false, code: "internal", error: "Failed to load annotations" };
  }
}

export async function addNote(input: {
  db: Db;
  orgId: string;
  applicationId: string;
  authorId: string;
  authorName: string | null;
  body: string;
}): Promise<AnnotationResult<ApplicationNote>> {
  const { db, orgId, applicationId, authorId, authorName, body } = input;
  if (!body.trim()) return { ok: false, code: "validation", error: "Note body is required" };
  try {
    // INSERT gated on the application existing in the org (no separate SELECT).
    const inserted = await db
      .insert(applicationNotes)
      .values({ applicationId, orgId, authorId, authorName, body })
      .$dynamic()
      // gate: only insert if the application belongs to the org
      .where(sql`EXISTS (SELECT 1 FROM ${applications} WHERE ${applications.id} = ${applicationId} AND ${applications.orgId} = ${orgId})`)
      .returning({
        id: applicationNotes.id,
        authorId: applicationNotes.authorId,
        authorName: applicationNotes.authorName,
        body: applicationNotes.body,
        createdAt: applicationNotes.createdAt,
      });
    const note = inserted[0];
    if (!note) return { ok: false, code: "not_found", error: "Application not found" };

    await db.insert(applicationAuditLogs).values({
      applicationId,
      actorUserId: authorId,
      action: "note_added",
      details: { noteId: note.id },
      orgId,
    });

    return { ok: true, value: note as ApplicationNote };
  } catch (err) {
    logError(err, { action: "applications/annotations/addNote", extra: { orgId, applicationId } });
    return { ok: false, code: "internal", error: "Failed to add note" };
  }
}

export async function setTags(input: {
  db: Db;
  orgId: string;
  applicationId: string;
  tags: string[];
}): Promise<AnnotationResult<string[]>> {
  const { db, orgId, applicationId, tags } = input;
  try {
    const updated = await db
      .update(applications)
      .set({ tags })
      .where(and(eq(applications.id, applicationId), eq(applications.orgId, orgId)))
      .returning({ tags: applications.tags });
    const row = updated[0];
    if (!row) return { ok: false, code: "not_found", error: "Application not found" };
    return { ok: true, value: row.tags ?? [] };
  } catch (err) {
    logError(err, { action: "applications/annotations/setTags", extra: { orgId, applicationId } });
    return { ok: false, code: "internal", error: "Failed to set tags" };
  }
}

export async function setScore(input: {
  db: Db;
  orgId: string;
  applicationId: string;
  adminId: string;
  adminName: string | null;
  value: number;
}): Promise<AnnotationResult<ApplicationScore>> {
  const { db, orgId, applicationId, adminId, adminName, value } = input;
  if (!Number.isInteger(value) || value < 1 || value > 5) {
    return { ok: false, code: "validation", error: "Score must be an integer from 1 to 5" };
  }
  try {
    // Upsert gated on the application existing in the org.
    const upserted = await db
      .insert(applicationScores)
      .values({ applicationId, orgId, adminId, adminName, value })
      .$dynamic()
      .where(sql`EXISTS (SELECT 1 FROM ${applications} WHERE ${applications.id} = ${applicationId} AND ${applications.orgId} = ${orgId})`)
      .onConflictDoUpdate({
        target: [applicationScores.applicationId, applicationScores.adminId],
        set: { value, adminName, updatedAt: sql`now()` },
      })
      .returning({
        adminId: applicationScores.adminId,
        adminName: applicationScores.adminName,
        value: applicationScores.value,
        updatedAt: applicationScores.updatedAt,
      });
    const score = upserted[0];
    if (!score) return { ok: false, code: "not_found", error: "Application not found" };
    return { ok: true, value: score as ApplicationScore };
  } catch (err) {
    logError(err, { action: "applications/annotations/setScore", extra: { orgId, applicationId } });
    return { ok: false, code: "internal", error: "Failed to set score" };
  }
}
```

> If Drizzle's query builder rejects `.where(...)` after `.insert().values()` even with `$dynamic()` (the gated-insert pattern), fall back to a raw `db.execute(sql\`INSERT ... SELECT ... WHERE EXISTS ... RETURNING ...\`)` for `addNote`/`setScore` — keep the same Result semantics (zero rows → `not_found`). Verify which form compiles during Step 3 and adjust; do NOT add a separate SELECT round-trip.

- [ ] **Step 2: Write the tests**

Create `packages/portal-data/src/applications/annotations.test.ts`:

```ts
import { describe, expect, it, vi } from "vitest";

vi.mock("@playa-os/portal-infra/errors/logger", () => ({ logError: vi.fn() }));

import { addNote, getAnnotations, setScore, setTags } from "./annotations";

const base = { orgId: "org-1", applicationId: "app-1" } as const;

describe("getAnnotations", () => {
  it("assembles tags + notes + scores", async () => {
    const db = {
      select: vi.fn(() => ({
        from: () => ({ where: () => ({ orderBy: () => Promise.resolve([{ id: "n1", authorId: "a1", authorName: "A", body: "b", createdAt: "t" }]) }) }),
      })),
    } as never;
    // First select (tags) has no orderBy; emulate by making where() awaitable too.
    (db as { select: ReturnType<typeof vi.fn> }).select = vi.fn()
      .mockReturnValueOnce({ from: () => ({ where: () => Promise.resolve([{ tags: ["x"] }]) }) })
      .mockReturnValueOnce({ from: () => ({ where: () => ({ orderBy: () => Promise.resolve([{ id: "n1", authorId: "a1", authorName: "A", body: "b", createdAt: "t" }]) }) }) })
      .mockReturnValueOnce({ from: () => ({ where: () => Promise.resolve([{ adminId: "a1", adminName: "A", value: 4, updatedAt: "t" }]) }) });

    const res = await getAnnotations({ db, ...base });
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.value.tags).toEqual(["x"]);
      expect(res.value.notes).toHaveLength(1);
      expect(res.value.scores[0].value).toBe(4);
    }
  });

  it("returns not_found when the application is missing in the org", async () => {
    const db = {
      select: vi.fn()
        .mockReturnValueOnce({ from: () => ({ where: () => Promise.resolve([]) }) })
        .mockReturnValueOnce({ from: () => ({ where: () => ({ orderBy: () => Promise.resolve([]) }) }) })
        .mockReturnValueOnce({ from: () => ({ where: () => Promise.resolve([]) }) }),
    } as never;
    const res = await getAnnotations({ db, ...base });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.code).toBe("not_found");
  });
});

describe("addNote", () => {
  function insertDb(returns: unknown[]) {
    return {
      insert: vi.fn()
        .mockReturnValueOnce({ values: () => ({ $dynamic: () => ({ where: () => ({ returning: () => Promise.resolve(returns) }) }) }) })
        .mockReturnValueOnce({ values: () => Promise.resolve(undefined) }), // audit log insert
    } as never;
  }
  it("inserts a note (and writes the audit log) when the app exists", async () => {
    const db = insertDb([{ id: "n1", authorId: "a1", authorName: "A", body: "hi", createdAt: "t" }]);
    const res = await addNote({ db, ...base, authorId: "a1", authorName: "A", body: "hi" });
    expect(res.ok).toBe(true);
    if (res.ok) expect(res.value.id).toBe("n1");
  });
  it("returns not_found when the app does not exist (zero rows)", async () => {
    const db = insertDb([]);
    const res = await addNote({ db, ...base, authorId: "a1", authorName: "A", body: "hi" });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.code).toBe("not_found");
  });
  it("rejects an empty body", async () => {
    const res = await addNote({ db: {} as never, ...base, authorId: "a1", authorName: "A", body: "   " });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.code).toBe("validation");
  });
});

describe("setTags", () => {
  function updateDb(returns: unknown[]) {
    return { update: () => ({ set: () => ({ where: () => ({ returning: () => Promise.resolve(returns) }) }) }) } as never;
  }
  it("replaces tags and returns them", async () => {
    const res = await setTags({ db: updateDb([{ tags: ["a", "b"] }]), ...base, tags: ["a", "b"] });
    expect(res).toEqual({ ok: true, value: ["a", "b"] });
  });
  it("returns not_found when no row updated", async () => {
    const res = await setTags({ db: updateDb([]), ...base, tags: ["a"] });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.code).toBe("not_found");
  });
});

describe("setScore", () => {
  function upsertDb(returns: unknown[]) {
    return {
      insert: () => ({ values: () => ({ $dynamic: () => ({ where: () => ({ onConflictDoUpdate: () => ({ returning: () => Promise.resolve(returns) }) }) }) }) }),
    } as never;
  }
  it("rejects an out-of-range value", async () => {
    const res = await setScore({ db: {} as never, ...base, adminId: "a1", adminName: "A", value: 9 });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.code).toBe("validation");
  });
  it("upserts and returns the score", async () => {
    const res = await setScore({ db: upsertDb([{ adminId: "a1", adminName: "A", value: 4, updatedAt: "t" }]), ...base, adminId: "a1", adminName: "A", value: 4 });
    expect(res.ok).toBe(true);
    if (res.ok) expect(res.value.value).toBe(4);
  });
  it("returns not_found when the app gate yields zero rows", async () => {
    const res = await setScore({ db: upsertDb([]), ...base, adminId: "a1", adminName: "A", value: 4 });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.code).toBe("not_found");
  });
});
```

- [ ] **Step 3: Run tests + adjust the gated-insert form if needed**

Run: `npx vitest run packages/portal-data/src/applications/annotations.test.ts`
Expected: PASS. If the `$dynamic().where()` chain on an INSERT does not typecheck/compile (verify by also running `pnpm --filter @playa-os/portal-data exec tsc --noEmit -p tsconfig.json 2>&1 | grep annotations`), switch `addNote`/`setScore` to the raw `db.execute(sql\`...\`)` gated form and update the mocks to match (mock `db.execute`). Keep the zero-rows→`not_found` semantics and the single-round-trip requirement.

- [ ] **Step 4: Commit**

```bash
git add packages/portal-data/src/applications/annotations.ts packages/portal-data/src/applications/annotations.test.ts
git commit -m "feat(portal-data): application annotations core (PLA-698)"
```

---

## Task 4: Embed routes (on the existing applications admin router)

**Files:**
- Modify: `services/api/src/routes/embed/admin/applications.ts`
- Modify: `services/api/src/routes/embed/admin/__tests__/applications.test.ts`

- [ ] **Step 1: Write failing route tests**

Append to `services/api/src/routes/embed/admin/__tests__/applications.test.ts`. (The file already mocks `authenticateEmbedAdminRequest`; add a mock for the annotations core and assert the 4 routes. If the existing file mocks `@playa-os/portal-data/applications/transition`, add a parallel `vi.mock("@playa-os/portal-data/applications/annotations", ...)`.)

```ts
const anno = vi.hoisted(() => ({ get: vi.fn(), addNote: vi.fn(), setTags: vi.fn(), setScore: vi.fn() }));
vi.mock("@playa-os/portal-data/applications/annotations", () => ({
  getAnnotations: (...a: unknown[]) => anno.get(...a),
  addNote: (...a: unknown[]) => anno.addNote(...a),
  setTags: (...a: unknown[]) => anno.setTags(...a),
  setScore: (...a: unknown[]) => anno.setScore(...a),
}));
```
(Place the `vi.mock` at top-level with the others. Ensure the admin-auth mock's success value includes `name: "Admin One"`.)

```ts
describe("annotations routes", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    auth.fn.mockResolvedValue({ orgId: "org-1", profileId: "admin-1", supabaseUserId: "s-1", role: "admin", name: "Admin One", error: null });
  });

  it("GET /:id/annotations → 200", async () => {
    anno.get.mockResolvedValue({ ok: true, value: { notes: [], tags: ["x"], scores: [] } });
    const res = await embedAdminApplications.request("/app-1/annotations", { headers: { authorization: "Bearer t" } });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ notes: [], tags: ["x"], scores: [] });
  });

  it("POST /:id/notes → 201 and derives author from auth", async () => {
    anno.addNote.mockResolvedValue({ ok: true, value: { id: "n1", authorId: "admin-1", authorName: "Admin One", body: "hi", createdAt: "t" } });
    const res = await embedAdminApplications.request("/app-1/notes", {
      method: "POST", headers: { authorization: "Bearer t", "Content-Type": "application/json" },
      body: JSON.stringify({ body: "hi", authorId: "HACKER" }),
    });
    expect(res.status).toBe(201);
    expect(anno.addNote).toHaveBeenCalledWith(expect.objectContaining({ authorId: "admin-1", authorName: "Admin One" }));
  });

  it("POST /:id/notes → 400 on empty body", async () => {
    const res = await embedAdminApplications.request("/app-1/notes", {
      method: "POST", headers: { authorization: "Bearer t", "Content-Type": "application/json" },
      body: JSON.stringify({ body: "" }),
    });
    expect(res.status).toBe(400);
    expect(anno.addNote).not.toHaveBeenCalled();
  });

  it("PUT /:id/tags → 200", async () => {
    anno.setTags.mockResolvedValue({ ok: true, value: ["a"] });
    const res = await embedAdminApplications.request("/app-1/tags", {
      method: "PUT", headers: { authorization: "Bearer t", "Content-Type": "application/json" },
      body: JSON.stringify({ tags: ["a"] }),
    });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual(["a"]);
  });

  it("PUT /:id/scores → 200 and derives admin from auth", async () => {
    anno.setScore.mockResolvedValue({ ok: true, value: { adminId: "admin-1", adminName: "Admin One", value: 4, updatedAt: "t" } });
    const res = await embedAdminApplications.request("/app-1/scores", {
      method: "PUT", headers: { authorization: "Bearer t", "Content-Type": "application/json" },
      body: JSON.stringify({ value: 4 }),
    });
    expect(res.status).toBe(200);
    expect(anno.setScore).toHaveBeenCalledWith(expect.objectContaining({ adminId: "admin-1", adminName: "Admin One", value: 4 }));
  });

  it("PUT /:id/scores → 404 when core says not_found", async () => {
    anno.setScore.mockResolvedValue({ ok: false, code: "not_found", error: "missing" });
    const res = await embedAdminApplications.request("/app-1/scores", {
      method: "PUT", headers: { authorization: "Bearer t", "Content-Type": "application/json" },
      body: JSON.stringify({ value: 4 }),
    });
    expect(res.status).toBe(404);
  });

  it("annotation routes 403 on auth failure", async () => {
    auth.fn.mockResolvedValue({ orgId: null, profileId: null, supabaseUserId: null, role: null, name: null, error: "Admin access required", status: 403 });
    const res = await embedAdminApplications.request("/app-1/annotations", { headers: { authorization: "Bearer t" } });
    expect(res.status).toBe(403);
  });
});
```

- [ ] **Step 2: Run → verify FAIL**

Run: `npx vitest run services/api/src/routes/embed/admin/__tests__/applications.test.ts -t annotations`

- [ ] **Step 3: Register the routes on `embedAdminApplications`**

In `services/api/src/routes/embed/admin/applications.ts`, add imports + a small Result→HTTP helper + the 4 routes (after the existing `PATCH /:id`, before `export`):

```ts
import { addNote, getAnnotations, setScore, setTags } from "@playa-os/portal-data/applications/annotations";
import { db } from "@playa-os/db/client";
// (z, authenticateEmbedAdminRequest, Hono already imported)

function annotationStatus(code: "not_found" | "validation" | "internal"): 404 | 400 | 500 {
  return code === "not_found" ? 404 : code === "validation" ? 400 : 500;
}

embedAdminApplications.get("/:id/annotations", async (c) => {
  const auth = await authenticateEmbedAdminRequest(c.req.raw as unknown as NextRequest);
  if (auth.error !== null) return c.json({ error: auth.error, code: "auth" }, auth.status);
  const result = await getAnnotations({ db, orgId: auth.orgId, applicationId: c.req.param("id") });
  if (!result.ok) return c.json({ error: result.error, code: result.code }, annotationStatus(result.code));
  return c.json(result.value, 200);
});

const noteSchema = z.object({ body: z.string().min(1) });
embedAdminApplications.post("/:id/notes", async (c) => {
  const auth = await authenticateEmbedAdminRequest(c.req.raw as unknown as NextRequest);
  if (auth.error !== null) return c.json({ error: auth.error, code: "auth" }, auth.status);
  let raw: unknown;
  try { raw = await c.req.json(); } catch { return c.json({ error: "Invalid JSON", code: "invalid_json" }, 400); }
  const parsed = noteSchema.safeParse(raw);
  if (!parsed.success) return c.json({ error: parsed.error.issues[0]?.message ?? "Invalid body", code: "validation" }, 400);
  const result = await addNote({
    db, orgId: auth.orgId, applicationId: c.req.param("id"),
    authorId: auth.profileId, authorName: auth.name, body: parsed.data.body,
  });
  if (!result.ok) return c.json({ error: result.error, code: result.code }, annotationStatus(result.code));
  return c.json(result.value, 201);
});

const tagsSchema = z.object({ tags: z.array(z.string()) });
embedAdminApplications.put("/:id/tags", async (c) => {
  const auth = await authenticateEmbedAdminRequest(c.req.raw as unknown as NextRequest);
  if (auth.error !== null) return c.json({ error: auth.error, code: "auth" }, auth.status);
  let raw: unknown;
  try { raw = await c.req.json(); } catch { return c.json({ error: "Invalid JSON", code: "invalid_json" }, 400); }
  const parsed = tagsSchema.safeParse(raw);
  if (!parsed.success) return c.json({ error: parsed.error.issues[0]?.message ?? "Invalid body", code: "validation" }, 400);
  const result = await setTags({ db, orgId: auth.orgId, applicationId: c.req.param("id"), tags: parsed.data.tags });
  if (!result.ok) return c.json({ error: result.error, code: result.code }, annotationStatus(result.code));
  return c.json(result.value, 200);
});

const scoreSchema = z.object({ value: z.number().int().min(1).max(5) });
embedAdminApplications.put("/:id/scores", async (c) => {
  const auth = await authenticateEmbedAdminRequest(c.req.raw as unknown as NextRequest);
  if (auth.error !== null) return c.json({ error: auth.error, code: "auth" }, auth.status);
  let raw: unknown;
  try { raw = await c.req.json(); } catch { return c.json({ error: "Invalid JSON", code: "invalid_json" }, 400); }
  const parsed = scoreSchema.safeParse(raw);
  if (!parsed.success) return c.json({ error: parsed.error.issues[0]?.message ?? "Invalid body", code: "validation" }, 400);
  const result = await setScore({
    db, orgId: auth.orgId, applicationId: c.req.param("id"),
    adminId: auth.profileId, adminName: auth.name, value: parsed.data.value,
  });
  if (!result.ok) return c.json({ error: result.error, code: result.code }, annotationStatus(result.code));
  return c.json(result.value, 200);
});
```
If `db` / `NextRequest` / `z` are already imported in this file (they are, for the transition route), don't duplicate the imports — only add the annotations-core import and the new helper/routes.

- [ ] **Step 4: Run → verify PASS** (`npx vitest run services/api/src/routes/embed/admin/__tests__/applications.test.ts`).

- [ ] **Step 5: Commit**

```bash
git add services/api/src/routes/embed/admin/applications.ts services/api/src/routes/embed/admin/__tests__/applications.test.ts
git commit -m "feat(api): application annotation embed routes (PLA-698)"
```

---

## Task 5: api-client methods + types

**Files:**
- Modify: `packages/api-client/src/types.ts`, `client.ts`, `index.ts`, `client.test.ts`

- [ ] **Step 1: Write failing tests**

Append to `packages/api-client/src/client.test.ts` (inside the top-level `describe`):

```ts
describe("admin.applications annotations", () => {
  it("getAnnotations GETs with Bearer", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ notes: [], tags: [], scores: [] }), { status: 200, headers: { "Content-Type": "application/json" } }));
    vi.stubGlobal("fetch", fetchMock);
    const c = createClient({ baseUrl: "https://x/", apiKey: "pk" });
    await c.admin.applications.getAnnotations("app-1", { accessToken: "jwt" });
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("https://x/api/embed/v1/admin/applications/app-1/annotations");
    expect((init.headers as Record<string, string>).Authorization).toBe("Bearer jwt");
    expect(init.method ?? "GET").toBe("GET");
  });

  it("addNote POSTs the body", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ id: "n1" }), { status: 201, headers: { "Content-Type": "application/json" } }));
    vi.stubGlobal("fetch", fetchMock);
    const c = createClient({ baseUrl: "https://x/", apiKey: "pk" });
    await c.admin.applications.addNote("app-1", { body: "hi" }, { accessToken: "jwt" });
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("https://x/api/embed/v1/admin/applications/app-1/notes");
    expect(init.method).toBe("POST");
  });

  it("setScore PUTs the value", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ adminId: "a", value: 4 }), { status: 200, headers: { "Content-Type": "application/json" } }));
    vi.stubGlobal("fetch", fetchMock);
    const c = createClient({ baseUrl: "https://x/", apiKey: "pk" });
    await c.admin.applications.setScore("app-1", { value: 4 }, { accessToken: "jwt" });
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("https://x/api/embed/v1/admin/applications/app-1/scores");
    expect(init.method).toBe("PUT");
  });
});
```

- [ ] **Step 2: Run → verify FAIL**

Run: `npx vitest run packages/api-client/src/client.test.ts -t "annotations"`

- [ ] **Step 3: Add types**

In `packages/api-client/src/types.ts`:
```ts
export interface ApplicationNote {
  id: string;
  authorId: string;
  authorName: string | null;
  body: string;
  createdAt: string;
}
export interface ApplicationScore {
  adminId: string;
  adminName: string | null;
  value: number;
  updatedAt: string;
}
export interface ApplicationAnnotations {
  notes: ApplicationNote[];
  tags: string[];
  scores: ApplicationScore[];
}
```

- [ ] **Step 4: Add `adminEmbedGet` + the methods**

In `packages/api-client/src/client.ts`, after `adminEmbed`, add:
```ts
async function adminEmbedGet<T>(url: string, accessToken: string, signal?: AbortSignal): Promise<T> {
  const res = await fetch(url, { headers: { Authorization: `Bearer ${accessToken}` }, signal });
  if (!res.ok) throw await parseError(res);
  return res.json() as Promise<T>;
}
```
Import `ApplicationAnnotations`, `ApplicationNote`, `ApplicationScore` into the `./types.js` type-import group. Add to the `admin.applications` object (after `transition`), using `adminEmbed` for writes (note: `adminEmbed` takes `"POST" | "PATCH"` — extend its union to include `"PUT"`):
```ts
      getAnnotations: (id: string, opts: { accessToken: string; signal?: AbortSignal }): Promise<ApplicationAnnotations> =>
        adminEmbedGet(buildEmbedUrl(this.embedBaseUrl, `/admin/applications/${encodeURIComponent(id)}/annotations`), opts.accessToken, opts.signal),
      addNote: (id: string, payload: { body: string }, opts: { accessToken: string; signal?: AbortSignal }): Promise<ApplicationNote> =>
        adminEmbed("POST", buildEmbedUrl(this.embedBaseUrl, `/admin/applications/${encodeURIComponent(id)}/notes`), opts.accessToken, payload, opts.signal),
      setTags: (id: string, payload: { tags: string[] }, opts: { accessToken: string; signal?: AbortSignal }): Promise<string[]> =>
        adminEmbed("PUT", buildEmbedUrl(this.embedBaseUrl, `/admin/applications/${encodeURIComponent(id)}/tags`), opts.accessToken, payload, opts.signal),
      setScore: (id: string, payload: { value: number }, opts: { accessToken: string; signal?: AbortSignal }): Promise<ApplicationScore> =>
        adminEmbed("PUT", buildEmbedUrl(this.embedBaseUrl, `/admin/applications/${encodeURIComponent(id)}/scores`), opts.accessToken, payload, opts.signal),
```
Change `adminEmbed`'s signature `method: "POST" | "PATCH"` → `method: "POST" | "PATCH" | "PUT"`.

- [ ] **Step 5: Export the types**

In `packages/api-client/src/index.ts`, add `ApplicationAnnotations`, `ApplicationNote`, `ApplicationScore` to the `export type { … } from "./types.js";` list.

- [ ] **Step 6: Run + build**

Run: `npx vitest run packages/api-client/src/client.test.ts` (PASS) then `pnpm --filter @playaos/api-client run build` (success).

- [ ] **Step 7: Commit**

```bash
git add packages/api-client/src/types.ts packages/api-client/src/client.ts packages/api-client/src/index.ts packages/api-client/src/client.test.ts
git commit -m "feat(api-client): admin application annotation methods + types (PLA-698)"
```

---

## Task 6: ADR 033

**Files:**
- Create: `docs/decisions/033-application-annotations-schema.md`

- [ ] **Step 1: Read ADR 032 for format**, then write `docs/decisions/033-application-annotations-schema.md` (Status: Accepted, Date 2026-06-04, PR: pending). Capture, per the spec's ADR section:
  - **Context:** admin triage needs structured authored notes/tags/scores; `applications` has nowhere to store them; the embed/admin foundation now exists (PLA-702).
  - **Decision:** `application_notes` (append-only) + `application_scores` (`unique(application_id, admin_id)` for per-admin upsert) tables + `applications.tags text[]`; org-scoped SELECT RLS, service-role writes (ADR-013); annotations core in portal-data per ADR-032; routes on the existing `embedAdminApplications` router.
  - **Alternatives:** single `annotations jsonb` blob (rejected — per-admin score upsert needs a DB unique constraint, concurrent admins would clobber a shared blob); `application_tags` reference table like `member_tags` (rejected — tenant-owned freeform vocabulary, no per-tag metadata).
  - **Distinctness:** the legacy `applications.interviewer_notes`/`interview_red_flags` jsonb are interview-stage artifacts, left untouched — not the same concept.
  - **Consequences:** unblocks BRC annotation surfaces (after api-client publish); `note_added` audit entries now actually written; no change to tRPC/apps-portal.

- [ ] **Step 2: Commit**

```bash
git add docs/decisions/033-application-annotations-schema.md
git commit -m "docs(adr): 033 application annotations schema (PLA-698)"
```

---

## Task 7: Full verification

**Files:** none.

- [ ] **Step 1: Run all affected suites**

Run: `npx vitest run packages/portal-data/src/applications packages/api-client/src/client.test.ts services/api/src/routes/embed/admin`
Expected: all PASS.

- [ ] **Step 2: Build the type gate**

Run: `pnpm --filter @playaos/api-client run build && pnpm --filter @playa-os/api run build`
Expected: both succeed. The `services/api` build confirms the annotations core import resolves through `@playa-os/portal-data/applications/annotations` and the new schema tables typecheck.

- [ ] **Step 3: Lint**

Run: `npx biome check packages/portal-data/src/applications/annotations.ts packages/portal-data/src/applications/annotations.test.ts services/api/src/routes/embed/admin/applications.ts packages/api-client/src/client.ts packages/db/src/schema/schema.ts packages/portal-infra/src/embed/auth.ts`
Expected: clean (`--write` then re-run tests if it reports fixable formatting).

- [ ] **Step 4: Confirm migration + portal-data export resolution**

Run:
```bash
ls supabase/migrations/ | grep pla_698
node -e "const e=require('./packages/portal-data/package.json').exports; console.log(!!e['./applications/*'])"
```
Expected: the migration file exists; `./applications/*` export entry is `true` (added in PLA-702 sub-project 1 — `annotations.ts` resolves through it; no package.json change needed).

- [ ] **Step 5: Commit any fixups**

```bash
git add -A && git commit -m "chore: lint fixups for application annotations (PLA-698)" || echo "nothing to commit"
```

---

## Post-implementation (out of scope, tracked under PLA-698)

- Publish `@playaos/api-client` (version bump, like PLA-699) so BRC can import the annotation methods.
- Phase-2 batch `listAnnotations` (`Map<appId, ApplicationAnnotations>`) for list views.
- `pnpm db:pull` reconciliation against the live DB post-merge (the hand-added Drizzle schema mirrors the migration).
