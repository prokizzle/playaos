# Packing Template Sources Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let a personal MCP account opt into an additional "community" packing-template source (285 items from "Burning Man Packing List" by Jessie Newburn) alongside the curated base, joinable/leavable per user, clearly labeled as less rigorously sourced.

**Architecture:** `packing_template_items` gains a `source_list` column (`'curated'` default, or `'community'`). A new per-user join table (`packing_template_source_joins_user`, same shape as the existing hides tables) records which non-default sources a caller has opted into. `getResolvedPackingList` filters its base-item query to `source_list = 'curated' OR source_list = ANY(joined)`; `getPackingTemplate` (the unauthenticated/shared preview) stays curated-only explicitly. Three new MCP tools expose discovery (`playaos_list_packing_sources`) and the join/leave actions.

**Tech Stack:** Drizzle ORM, Supabase Postgres, Zod, `@modelcontextprotocol/server`, Vitest.

## Global Constraints

- Postgres version for squawk: 17.0 (`.squawk.toml`).
- Source values are exactly `"curated"` and `"community"` — a third source is a future migration, not built here.
- Only `"community"` is joinable/leavable; `"curated"` is always included and cannot be joined or left.
- No dedup between curated and community items when both are shown — accepted, hide individually via the existing `playaos_hide_packing_item`.
- Community items must carry `sourceList: "community"` in every read so a client can distinguish them from cited/reviewed curated items.
- `playaos_get_packing_template` and the public REST endpoint (`/api/public/packing-list`) stay curated-only and unpersonalized — no source param, no account lookup.
- Never hand-edit an already-applied migration; a schema fix after this ships is a new migration.
- The frozen list at `packages/db/src/seed/packing-template/community-source.ts` (moved from `scripts/packing-dedupe-legacy-list.ts` in Task 2) must not be hand-edited or duplicated — both consumers (the community-source generator and the camp-copy dedupe dry-run tool) import the same array.

---

### Task 1: Schema and migration

**Files:**
- Modify: `packages/db/src/schema/packing-template.ts`
- Create: `supabase/migrations/20260809120000_packing_template_sources.sql`

**Interfaces:**
- Produces: `PACKING_TEMPLATE_SOURCES` (`["curated", "community"]`), `PackingTemplateSource` type, `JOINABLE_PACKING_SOURCES` (`["community"]`), `JoinablePackingSource` type, `packingTemplateItems.sourceList` column, `packingTemplateSourceJoinsUser` table (columns: `id`, `supabaseUserId`, `sourceList`, `createdAt`).

- [ ] **Step 1: Add the source constants and the `sourceList` column**

In `packages/db/src/schema/packing-template.ts`, add after the existing `PACKING_ITEM_STATUSES` / `PackingItemStatusValue` declarations:

```ts
export const PACKING_TEMPLATE_SOURCES = ["curated", "community"] as const;

export type PackingTemplateSource = (typeof PACKING_TEMPLATE_SOURCES)[number];

/** Sources a caller can opt into beyond the always-included curated base. */
export const JOINABLE_PACKING_SOURCES = ["community"] as const;

export type JoinablePackingSource = (typeof JOINABLE_PACKING_SOURCES)[number];
```

In the same file, add a `sourceList` field to `packingTemplateItems`'s column list (after `sortOrder`):

```ts
    /** 'curated' (default, always shown) or 'community' (opt-in per user via a join row). */
    sourceList: text("source_list").notNull().default("curated"),
```

And add a CHECK constraint to `packingTemplateItems`'s `(table) => [...]` array, alongside the existing `unique`/`index`/`pgPolicy` entries:

```ts
    check(
      "packing_template_items_source_list_check",
      sql`source_list = ANY (ARRAY['curated','community']::text[])`,
    ),
```

- [ ] **Step 2: Add the per-user source-join table**

In the same file, add a new table after `packingTemplateHidesUser`:

```ts
/**
 * Presence of a row means the user has opted into that source. 'curated' is never a row here
 * — it's always included, so there's nothing to record. Same shape as
 * packingTemplateHidesUser: one FOR ALL policy keyed on supabase_user_id.
 */
export const packingTemplateSourceJoinsUser = pgTable(
  "packing_template_source_joins_user",
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    supabaseUserId: uuid("supabase_user_id")
      .notNull()
      .references(() => globalAccounts.id, { onDelete: "cascade" }),
    sourceList: text("source_list").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
  },
  (table) => [
    unique("packing_template_source_joins_user_key").on(table.supabaseUserId, table.sourceList),
    pgPolicy("packing_template_source_joins_user_write_own", {
      as: "permissive",
      for: "all",
      to: ["authenticated"],
      using: sql`(supabase_user_id = current_supabase_user_id())`,
      withCheck: sql`(supabase_user_id = current_supabase_user_id())`,
    }),
    check(
      "packing_template_source_joins_user_source_list_check",
      sql`source_list = ANY (ARRAY['community']::text[])`,
    ),
  ],
);
```

- [ ] **Step 3: Write the migration**

Create `supabase/migrations/20260809120000_packing_template_sources.sql`:

```sql
-- Opt-in packing-template sources: a caller can join an additional source (currently just
-- 'community', the 285-item Jessie Newburn list) alongside the always-included curated base.
-- See docs/superpowers/specs/2026-08-09-packing-template-sources-design.md.

set lock_timeout = '2s';
set statement_timeout = '60s';

ALTER TABLE public.packing_template_items ADD COLUMN source_list text NOT NULL DEFAULT 'curated';
-- The column above defaults every existing row to 'curated' in the same statement, so there is
-- no pre-existing data for the validation scan to disagree with.
-- squawk-ignore constraint-missing-not-valid
ALTER TABLE public.packing_template_items ADD CONSTRAINT packing_template_items_source_list_check
  CHECK (source_list = ANY (ARRAY['curated','community']::text[]));

CREATE TABLE public.packing_template_source_joins_user (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  supabase_user_id uuid NOT NULL REFERENCES public.global_accounts (id) ON DELETE CASCADE,
  source_list text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT packing_template_source_joins_user_key UNIQUE (supabase_user_id, source_list),
  CONSTRAINT packing_template_source_joins_user_source_list_check CHECK (source_list = ANY (ARRAY['community']::text[]))
);

ALTER TABLE public.packing_template_source_joins_user ENABLE ROW LEVEL SECURITY;
CREATE POLICY packing_template_source_joins_user_write_own ON public.packing_template_source_joins_user
  FOR ALL TO authenticated
  USING (supabase_user_id = current_supabase_user_id())
  WITH CHECK (supabase_user_id = current_supabase_user_id());
```

- [ ] **Step 4: Verify against squawk**

Run: `squawk --config .squawk.toml supabase/migrations/20260809120000_packing_template_sources.sql`
Expected: `Found 0 issues in 1 file`. If squawk is not on PATH, run `npx --yes squawk-cli@2.57.0 --config .squawk.toml supabase/migrations/20260809120000_packing_template_sources.sql` instead.

- [ ] **Step 5: Typecheck**

Run: `pnpm --filter @playa-os/db run typecheck`
Expected: passes with no errors.

- [ ] **Step 6: Commit**

```bash
git add packages/db/src/schema/packing-template.ts supabase/migrations/20260809120000_packing_template_sources.sql
git commit -m "feat(db): add opt-in packing-template sources schema"
```

---

### Task 2: Move the frozen community list into packages/db

**Files:**
- Create: `packages/db/src/seed/packing-template/community-source.ts` (moved from `scripts/packing-dedupe-legacy-list.ts`)
- Modify: `packages/db/src/seed/packing-template/index.ts`
- Modify: `packages/db/src/index.ts`
- Modify: `scripts/packing-dedupe-dry-run.ts`

**Interfaces:**
- Consumes: nothing from earlier tasks.
- Produces: `COMMUNITY_PACKING_LIST: CommunityPackingCategory[]`, `CommunityPackingItem`, `CommunityPackingCategory` — exported from `@playa-os/db`, consumed by Task 3's `generateCommunityTemplateRows()`.

The 285-item list was frozen at `scripts/packing-dedupe-legacy-list.ts` for the camp-copy dedupe dry-run tool only, with a comment saying not to reuse it. This task moves it into `packages/db` so it can also seed the new community source — the dry-run tool and the community-source generator both need the exact same historical data, so one file serving both is correct (a second copy would drift).

- [ ] **Step 1: Move the file**

```bash
git mv scripts/packing-dedupe-legacy-list.ts packages/db/src/seed/packing-template/community-source.ts
```

- [ ] **Step 2: Rewrite the header and rename the exports**

In `packages/db/src/seed/packing-template/community-source.ts`, replace the file's header comment (everything before `export interface LegacyPackingItem`) with:

```ts
/**
 * Frozen source data: "Burning Man Packing List" by Jessie Newburn (jessienewburnwriter.com),
 * classified into packable items vs tasks. Do not hand-edit or regenerate — any change needs a
 * fresh AUTO-GENERATED pass from the original.
 *
 * Two consumers depend on this exact data staying frozen and identical between them:
 *
 *   1. `generateCommunityTemplateRows()` (./generator.ts) seeds these as the opt-in
 *      'community' packing_template_items source (2026-08-09 packing-template-sources design)
 *      — less rigorously cited than the curated base, joinable per user via
 *      playaos_join_packing_source.
 *   2. `scripts/packing-dedupe-dry-run.ts` classifies existing camps' `packing_list_items`
 *      rows against these names, for the still-deferred camp-copy dedupe migration (PLA-1071)
 *      — it needs the exact list camps were originally seeded with, not a paraphrase of it.
 *
 * Both need the identical historical list, so one frozen copy is correct — a second copy
 * would drift the moment either consumer's needs diverged. Import it, don't duplicate it.
 */
```

Then rename, leaving the 285-item data array itself untouched:
- `export interface LegacyPackingItem` → `export interface CommunityPackingItem`
- `export interface LegacyPackingCategory` → `export interface CommunityPackingCategory`
- `items: LegacyPackingItem[]` → `items: CommunityPackingItem[]`
- `export const LEGACY_PACKING_LIST: LegacyPackingCategory[]` → `export const COMMUNITY_PACKING_LIST: CommunityPackingCategory[]`

- [ ] **Step 3: Export it from the seed barrel and the package root**

In `packages/db/src/seed/packing-template/index.ts`, add alongside the existing named exports:

```ts
export type { CommunityPackingCategory, CommunityPackingItem } from "./community-source";
export { COMMUNITY_PACKING_LIST } from "./community-source";
```

In `packages/db/src/index.ts`, change:

```ts
export { seedPackingTemplate } from "./seed/packing-template";
```

to:

```ts
export { COMMUNITY_PACKING_LIST, seedPackingTemplate } from "./seed/packing-template";
```

- [ ] **Step 4: Repoint the dry-run script and keep its classifier curated-only**

In `scripts/packing-dedupe-dry-run.ts`:

Change:
```ts
import { dbAdmin, memberPackingItems, organizations, packingListItems, packingTemplateItems } from "@playa-os/db";
import { inArray } from "drizzle-orm";

import { LEGACY_PACKING_LIST } from "./packing-dedupe-legacy-list";
import { fileURLToPath } from "node:url";
```
to:
```ts
import {
  COMMUNITY_PACKING_LIST,
  dbAdmin,
  memberPackingItems,
  organizations,
  packingListItems,
  packingTemplateItems,
} from "@playa-os/db";
import { eq, inArray } from "drizzle-orm";

import { fileURLToPath } from "node:url";
```

Change the `buildBaseNames()` query — it must stay scoped to the curated source only. Now that `packing_template_items` also holds the 285 community rows (Task 4), an unfiltered query here would match camp rows against community-source names too, and this classifier's job is to compare against what every camp actually inherited from the base at seed time — the curated set, not an opt-in one:

```ts
  const templateRows = await dbAdmin
    .select({ name: packingTemplateItems.name, slug: packingTemplateItems.slug })
    .from(packingTemplateItems)
    .where(eq(packingTemplateItems.sourceList, "curated"));
```

Change the one remaining reference:
```ts
  const oldNames = new Set(LEGACY_PACKING_LIST.flatMap((category) => category.items.map((item) => item.name)));
```
to:
```ts
  const oldNames = new Set(COMMUNITY_PACKING_LIST.flatMap((category) => category.items.map((item) => item.name)));
```

- [ ] **Step 5: Run the existing tests to confirm nothing broke**

Run: `pnpm vitest run scripts/packing-dedupe-dry-run.test.ts --pool=forks`
Expected: PASS, unchanged (this file only tests the pure `classifyCampRow()`, untouched by this task).

Run: `pnpm --filter @playa-os/db run typecheck && pnpm --filter @playa-os/api run typecheck`
Expected: both pass (services/api's `export-openapi` and any other consumer of `@playa-os/db` still resolve).

- [ ] **Step 6: Commit**

```bash
git add scripts/packing-dedupe-legacy-list.ts packages/db/src/seed/packing-template/community-source.ts packages/db/src/seed/packing-template/index.ts packages/db/src/index.ts scripts/packing-dedupe-dry-run.ts
git commit -m "refactor(db): move the frozen community packing list into packages/db"
```

---

### Task 3: Generator support for the community source

**Files:**
- Modify: `packages/db/src/seed/packing-template/generator.ts`
- Modify: `packages/db/src/seed/packing-template/index.ts`
- Test: `packages/db/src/seed/packing-template/generator.test.ts` (create if it doesn't already exist — check first)

**Interfaces:**
- Consumes: `COMMUNITY_PACKING_LIST` (Task 2), `PackingTemplateSource` (Task 1).
- Produces: `generateCommunityTemplateRows(): TemplateRow[]`, `TemplateRow.sourceList: PackingTemplateSource`.

- [ ] **Step 1: Check for an existing generator test file**

Run: `ls packages/db/src/seed/packing-template/`
If a `generator.test.ts` already exists, read it before Step 4 below and extend it rather than creating a new one — match its existing style.

- [ ] **Step 2: Add `sourceList` to `TemplateRow` and to `generateTemplateRows()`'s output**

In `packages/db/src/seed/packing-template/generator.ts`, change the import line:
```ts
import type { ShelterType } from "../../schema/packing-template";
```
to:
```ts
import type { PackingTemplateSource, ShelterType } from "../../schema/packing-template";
```

Add a field to `TemplateRow`:
```ts
  sortOrder: number;
  sourceList: PackingTemplateSource;
```

In `generateTemplateRows()`, add `sourceList: "curated"` to the pushed row object (after `sortOrder: order++,`):
```ts
        sortOrder: order++,
        sourceList: "curated",
```

- [ ] **Step 3: Add the community row generator**

Below `generateTemplateRows()` in the same file, add:

```ts
import { COMMUNITY_PACKING_LIST } from "./community-source";

/**
 * Sort order offset for community rows so they follow all curated items when both appear in a
 * resolved list, rather than interleaving unpredictably (both counters would otherwise start
 * at 0, and merge order for tied sortOrder values depends on array-push order, not intent).
 */
const COMMUNITY_SORT_OFFSET = 1000;

/** Community-source rows: same slug/shape as generateTemplateRows(), no shelter/qty/source/contested data. */
export function generateCommunityTemplateRows(): TemplateRow[] {
  const rows: TemplateRow[] = [];
  let order = COMMUNITY_SORT_OFFSET;
  for (const category of COMMUNITY_PACKING_LIST) {
    for (const item of category.items) {
      rows.push({
        slug: slugify(category.name, item.name),
        category: category.name,
        name: item.name,
        notes: item.notes ?? null,
        shelters: [],
        qty: null,
        unit: null,
        source: null,
        contested: null,
        sortOrder: order++,
        sourceList: "community",
      });
    }
  }
  return rows;
}
```

Move the `import { COMMUNITY_PACKING_LIST } from "./community-source";` line to the top of the file with the other imports rather than inline — it's written here for placement clarity only.

- [ ] **Step 4: Write a test for the new generator function**

Create or extend `packages/db/src/seed/packing-template/generator.test.ts`:

```ts
import { describe, expect, it } from "vitest";

import { COMMUNITY_PACKING_LIST } from "./community-source";
import { generateCommunityTemplateRows, generateTemplateRows } from "./generator";

describe("generateTemplateRows", () => {
  it("tags every row as the curated source", () => {
    const rows = generateTemplateRows();
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.every((r) => r.sourceList === "curated")).toBe(true);
  });
});

describe("generateCommunityTemplateRows", () => {
  const communityCount = COMMUNITY_PACKING_LIST.reduce((n, c) => n + c.items.length, 0);

  it("produces one row per item in COMMUNITY_PACKING_LIST, tagged as the community source", () => {
    const rows = generateCommunityTemplateRows();
    expect(rows.length).toBe(communityCount);
    expect(rows.every((r) => r.sourceList === "community")).toBe(true);
  });

  it("does not collide on sort order with curated rows", () => {
    const curatedMax = Math.max(...generateTemplateRows().map((r) => r.sortOrder));
    const communityMin = Math.min(...generateCommunityTemplateRows().map((r) => r.sortOrder));
    expect(communityMin).toBeGreaterThan(curatedMax);
  });
});
```

If `generator.test.ts` already existed with different content (Step 1), add these two `describe` blocks to it instead of replacing the file.

- [ ] **Step 5: Run the test**

Run: `pnpm vitest run packages/db/src/seed/packing-template/generator.test.ts --pool=forks`
Expected: PASS, all tests green.

- [ ] **Step 6: Run the existing seed-migration drift test to confirm it's unaffected**

Run: `pnpm vitest run packages/db/src/schema/packing-template-seed.test.ts --pool=forks`
Expected: PASS, unchanged — `buildSeedSql()` only reads `slug/category/name/notes/shelters/qty/unit/source/contested/sortOrder` off each row, so adding `sourceList` to the row shape does not change its output.

- [ ] **Step 7: Commit**

```bash
git add packages/db/src/seed/packing-template/generator.ts packages/db/src/seed/packing-template/generator.test.ts packages/db/src/seed/packing-template/index.ts
git commit -m "feat(db): generate community-source packing-template rows"
```

---

### Task 4: Seed the community source via migration

**Files:**
- Modify: `scripts/generate-packing-template-seed-sql.ts`
- Create: `supabase/migrations/20260809130000_seed_packing_template_community_source.sql` (generated, see Step 3)
- Create: `packages/db/src/schema/packing-template-community-seed.test.ts`

**Interfaces:**
- Consumes: `generateCommunityTemplateRows()` (Task 3).
- Produces: `buildCommunitySeedSql(): string`.

- [ ] **Step 1: Add `buildCommunitySeedSql()`**

In `scripts/generate-packing-template-seed-sql.ts`, change the import line:
```ts
import { generateTemplateRows } from "../packages/db/src/seed/packing-template/generator";
```
to:
```ts
import { generateCommunityTemplateRows, generateTemplateRows } from "../packages/db/src/seed/packing-template/generator";
```

Add, after `buildSeedSql()`'s closing brace (leave `buildSeedSql()` itself completely untouched — the already-applied `20260808210000_seed_packing_template.sql` migration is pinned byte-for-byte against its exact current output):

```ts
/**
 * Builds the seed migration SQL for the opt-in community source. A separate function, not a
 * parameterized version of buildSeedSql(): that function's output is pinned byte-for-byte
 * against an already-applied migration, so it must never change shape.
 */
export function buildCommunitySeedSql(): string {
  const rows = generateCommunityTemplateRows();

  const values = rows
    .map(
      (r) =>
        `  (${sqlString(r.slug)}, ${sqlString(r.category)}, ${sqlString(r.name)}, ${sqlString(r.notes)}, ` +
        `${sqlTextArray(r.shelters)}, ${sqlNumber(r.qty)}, ${sqlString(r.unit)}, ${sqlString(r.source)}, ` +
        `${sqlString(r.contested)}, ${r.sortOrder}, 'community')`,
    )
    .join(",\n");

  return `-- Seed the opt-in community packing-template source (${rows.length} items): "Burning Man
-- Packing List" by Jessie Newburn — less rigorously sourced than the curated base, see
-- packages/db/src/seed/packing-template/community-source.ts. Generated by
-- scripts/generate-packing-template-seed-sql.ts community — do not hand-edit. Regenerating this
-- file after community-source.ts changes requires a NEW migration; Supabase never re-runs an
-- already-applied one. packing-template-community-seed.test.ts pins this file's row count and
-- slugs against the generator's current output so that drift fails loudly.
--
-- Upsert-by-slug, matching the curated seed's own conflict target — safe to re-run.

set lock_timeout = '2s';
set statement_timeout = '60s';

INSERT INTO public.packing_template_items (slug, category, name, notes, shelters, qty, unit, source, contested, sort_order, source_list)
VALUES
${values}
ON CONFLICT (slug) DO UPDATE SET
  category = excluded.category,
  name = excluded.name,
  notes = excluded.notes,
  shelters = excluded.shelters,
  qty = excluded.qty,
  unit = excluded.unit,
  source = excluded.source,
  contested = excluded.contested,
  sort_order = excluded.sort_order,
  source_list = excluded.source_list;
`;
}
```

Change the CLI runner at the bottom of the file:
```ts
if (import.meta.url === `file://${process.argv[1]}`) {
  process.stdout.write(buildSeedSql());
}
```
to:
```ts
if (import.meta.url === `file://${process.argv[1]}`) {
  process.stdout.write(process.argv[2] === "community" ? buildCommunitySeedSql() : buildSeedSql());
}
```

- [ ] **Step 2: Typecheck**

Run: `pnpm --filter @playa-os/db run typecheck` (this script isn't inside `packages/db`, but it imports from it — typecheck the workspace root instead: `pnpm exec tsc --noEmit -p scripts/tsconfig.json` if one exists, otherwise skip straight to Step 3, which exercises the same code via `tsx`.)

- [ ] **Step 3: Generate the migration file**

Run: `pnpm tsx scripts/generate-packing-template-seed-sql.ts community > supabase/migrations/20260809130000_seed_packing_template_community_source.sql`
Expected: the file is created with a header comment, `set lock_timeout`/`set statement_timeout`, and one `INSERT ... VALUES` row per community item.

- [ ] **Step 4: Verify against squawk**

Run: `squawk --config .squawk.toml supabase/migrations/20260809130000_seed_packing_template_community_source.sql`
Expected: `Found 0 issues in 1 file` (a plain INSERT has no DDL for squawk to flag).

- [ ] **Step 5: Write the drift test**

Create `packages/db/src/schema/packing-template-community-seed.test.ts`:

```ts
import { describe, expect, it } from "vitest";

import { buildCommunitySeedSql } from "../../../../scripts/generate-packing-template-seed-sql";
import { generateCommunityTemplateRows } from "../seed/packing-template/generator";
import { globSync, readFileSync } from "node:fs";
import { join } from "node:path";

const root = join(import.meta.dirname, "../../../..");
// Same rationale as packing-template-seed.test.ts: sort and take the last match so a future
// regeneration (a second file matching this glob) can't be picked nondeterministically.
const files = globSync("supabase/migrations/*_seed_packing_template_community_source.sql", { cwd: root }).sort();
const file = files[files.length - 1];

describe("packing template community-source seed migration", () => {
  it("exists", () => {
    expect(file, "run scripts/generate-packing-template-seed-sql.ts community to create it").toBeTruthy();
  });

  it("has one INSERT VALUES row per item the generator currently produces", () => {
    const sql = readFileSync(join(root, file), "utf8");
    const rows = generateCommunityTemplateRows();
    const valueLines = sql.match(/^\s*\(/gm) ?? [];
    expect(valueLines.length, "migration row count vs. generateCommunityTemplateRows() output").toBe(rows.length);
  });

  it("every generated slug appears in the migration text", () => {
    const sql = readFileSync(join(root, file), "utf8");
    const rows = generateCommunityTemplateRows();
    const missing = rows.filter((r) => !sql.includes(`'${r.slug}'`)).map((r) => r.slug);
    expect(missing, "slugs missing from the seed migration").toEqual([]);
  });

  it("upserts on slug and sets source_list, matching the community generator's shape", () => {
    const sql = readFileSync(join(root, file), "utf8");
    expect(sql).toMatch(/ON CONFLICT\s*\(\s*slug\s*\)\s*DO UPDATE/i);
    expect(sql).toMatch(/source_list\s*=\s*excluded\.source_list/i);
  });

  it("matches buildCommunitySeedSql()'s output byte-for-byte", () => {
    const sql = readFileSync(join(root, file), "utf8");
    expect(sql).toBe(buildCommunitySeedSql());
  });
});
```

- [ ] **Step 6: Run the test**

Run: `pnpm vitest run packages/db/src/schema/packing-template-community-seed.test.ts --pool=forks`
Expected: PASS, all 5 tests green.

- [ ] **Step 7: Run the curated seed-migration test to confirm it's still unaffected**

Run: `pnpm vitest run packages/db/src/schema/packing-template-seed.test.ts --pool=forks`
Expected: PASS, unchanged — its glob (`*_seed_packing_template.sql`) does not match the new file's name (`*_seed_packing_template_community_source.sql`).

- [ ] **Step 8: Commit**

```bash
git add scripts/generate-packing-template-seed-sql.ts supabase/migrations/20260809130000_seed_packing_template_community_source.sql packages/db/src/schema/packing-template-community-seed.test.ts
git commit -m "feat(db): seed the community packing-template source via migration"
```

---

### Task 5: Resolver and composition-layer changes

**Files:**
- Modify: `packages/db/src/queries/packing-resolver.ts`
- Modify: `packages/db/src/queries/packing-composition.ts`
- Test: `packages/db/src/queries/packing-resolver.test.ts` (extend — read it first)
- Test: `packages/db/src/queries/packing-composition.test.ts` (rewrite — full content given below)

**Interfaces:**
- Consumes: `packingTemplateSourceJoinsUser` (Task 1), `JoinablePackingSource` (Task 1).
- Produces: `BaseItem.sourceList?: string`, `ResolvedItem.sourceList?: string`, `joinPackingSource(supabaseUserId, source): Promise<void>`, `leavePackingSource(supabaseUserId, source): Promise<void>`, `listPackingSources(supabaseUserId): Promise<{ source: JoinablePackingSource; joined: boolean }[]>`.

- [ ] **Step 1: Add `sourceList` to the resolver's types**

In `packages/db/src/queries/packing-resolver.ts`, add an optional field to `BaseItem` (optional because `LayerItem extends BaseItem`, and camp/personal adds have no source-list concept — only base rows populate it):

```ts
export interface BaseItem {
  slug: string;
  category: string;
  name: string;
  notes: string | null;
  shelters: string[];
  qty: number | null;
  unit: string | null;
  source: string | null;
  contested: string | null;
  sortOrder: number;
  /** Only set for base-layer items — which packing-template source this came from. */
  sourceList?: string;
}
```

No other change to this file: `resolvePackingList()`'s spreads (`{ ...resolved, layer: "global", ... }`) already carry any field present on the input object through to the output, so `sourceList` flows into `ResolvedItem` (which extends `BaseItem`) without touching the merge logic itself.

- [ ] **Step 2: Read the existing resolver test file, then add one test**

Run: `cat packages/db/src/queries/packing-resolver.test.ts` first, to match its existing fixture style (variable names, how `BaseItem`/`ResolverInput` objects are constructed) before adding this test — do not guess the shape.

Add a test asserting `sourceList` passes through untouched for a base item and stays absent for camp/personal adds, using whatever fixture-building helpers the existing file already has. If the existing file constructs base items as inline object literals (most likely), add:

```ts
it("carries sourceList through for a base item, from the input object to the resolved output", () => {
  const base = [{ slug: "a", category: "Cat", name: "Item", notes: null, shelters: [], qty: null, unit: null, source: null, contested: null, sortOrder: 0, sourceList: "community" }];
  const result = resolvePackingList({
    base,
    campAdds: [],
    personalAdds: [],
    hiddenByOrg: new Set(),
    hiddenByUser: new Set(),
    statusBySlug: new Map(),
    shelter: null,
  });
  expect(result[0]?.sourceList).toBe("community");
});
```

Adjust the object literal's field order/style to match the file's existing convention if it differs.

- [ ] **Step 3: Run the resolver test**

Run: `pnpm vitest run packages/db/src/queries/packing-resolver.test.ts --pool=forks`
Expected: PASS, including the new test.

- [ ] **Step 4: Filter `getPackingTemplate()` to curated-only, explicitly**

In `packages/db/src/queries/packing-composition.ts`, change the import line:
```ts
import { and, eq, sql } from "drizzle-orm";
```
to:
```ts
import { and, eq, inArray, or, sql } from "drizzle-orm";
```

Change `getPackingTemplate()`:
```ts
export async function getPackingTemplate(shelter: string | null): Promise<ResolvedItem[]> {
  const base = (await dbAdmin
    .select()
    .from(packingTemplateItems)
    .orderBy(packingTemplateItems.sortOrder)) as BaseItem[];
```
to:
```ts
export async function getPackingTemplate(shelter: string | null): Promise<ResolvedItem[]> {
  const base = (await dbAdmin
    .select()
    .from(packingTemplateItems)
    .where(eq(packingTemplateItems.sourceList, "curated"))
    .orderBy(packingTemplateItems.sortOrder)) as BaseItem[];
```

This is the unauthenticated/shared preview tool (also backing `/api/public/packing-list` and the marketing site) — it must stay curated-only now that community rows exist in the same table, or it would start showing unvetted content with no way to opt out.

- [ ] **Step 5: Filter `getResolvedPackingList()`'s base query by joined sources**

The schema import at the top of the file gets its full final form in Step 6 below (it needs
`JoinablePackingSource` and `JOINABLE_PACKING_SOURCES` too, for the functions Step 6 adds) — skip
straight to editing the query body here.

Change the `base` fetch inside `getResolvedPackingList()`:
```ts
  const base = (await dbAdmin
    .select()
    .from(packingTemplateItems)
    .orderBy(packingTemplateItems.sortOrder)) as BaseItem[];
```
to:
```ts
  const joinedSources = opts.supabaseUserId
    ? (
        await dbAdmin
          .select({ sourceList: packingTemplateSourceJoinsUser.sourceList })
          .from(packingTemplateSourceJoinsUser)
          .where(eq(packingTemplateSourceJoinsUser.supabaseUserId, opts.supabaseUserId))
      ).map((r) => r.sourceList)
    : [];

  const base = (await dbAdmin
    .select()
    .from(packingTemplateItems)
    .where(
      joinedSources.length > 0
        ? or(eq(packingTemplateItems.sourceList, "curated"), inArray(packingTemplateItems.sourceList, joinedSources))
        : eq(packingTemplateItems.sourceList, "curated"),
    )
    .orderBy(packingTemplateItems.sortOrder)) as BaseItem[];
```

- [ ] **Step 6: Add the join/leave/list query functions**

Add to `packages/db/src/queries/packing-composition.ts`, after `unhidePackingItem`:

```ts
/**
 * Opt into an additional packing-template source. `source` excludes 'curated' at the type
 * level (JoinablePackingSource) — it's always included and there is nothing to join.
 */
export async function joinPackingSource(supabaseUserId: string, source: JoinablePackingSource): Promise<void> {
  await dbAdmin
    .insert(packingTemplateSourceJoinsUser)
    .values({ supabaseUserId, sourceList: source })
    .onConflictDoNothing({
      target: [packingTemplateSourceJoinsUser.supabaseUserId, packingTemplateSourceJoinsUser.sourceList],
    });
}

/** Undo `joinPackingSource` — that source's items stop appearing in the caller's resolved view. */
export async function leavePackingSource(supabaseUserId: string, source: JoinablePackingSource): Promise<void> {
  await dbAdmin
    .delete(packingTemplateSourceJoinsUser)
    .where(
      and(
        eq(packingTemplateSourceJoinsUser.supabaseUserId, supabaseUserId),
        eq(packingTemplateSourceJoinsUser.sourceList, source),
      ),
    );
}

/** Every joinable source and whether the caller has joined it. Data only — no display text. */
export async function listPackingSources(
  supabaseUserId: string,
): Promise<Array<{ source: JoinablePackingSource; joined: boolean }>> {
  const joined = new Set(
    (
      await dbAdmin
        .select({ sourceList: packingTemplateSourceJoinsUser.sourceList })
        .from(packingTemplateSourceJoinsUser)
        .where(eq(packingTemplateSourceJoinsUser.supabaseUserId, supabaseUserId))
    ).map((r) => r.sourceList),
  );
  return JOINABLE_PACKING_SOURCES.map((source) => ({ source, joined: joined.has(source) }));
}
```

Add `JoinablePackingSource` and `JOINABLE_PACKING_SOURCES` to the schema import at the top of the file:
```ts
import {
  type JoinablePackingSource,
  JOINABLE_PACKING_SOURCES,
  type PackingItemStatusValue,
  packingItemStatus,
  packingTemplateHidesOrg,
  packingTemplateHidesUser,
  packingTemplateItems,
  packingTemplateSourceJoinsUser,
} from "../schema/packing-template";
```

- [ ] **Step 7: Replace the composition test file**

Replace the full content of `packages/db/src/queries/packing-composition.test.ts` with:

```ts
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("./shelter-preference", () => ({ resolveShelterType: vi.fn().mockResolvedValue("shiftpod") }));

const { mockOnConflictDoNothing, mockOnConflictDoUpdate, mockDeleteWhere } = vi.hoisted(() => ({
  mockOnConflictDoNothing: vi.fn(async () => undefined),
  mockOnConflictDoUpdate: vi.fn(async () => undefined),
  mockDeleteWhere: vi.fn(async () => undefined),
}));

/**
 * `.where(...)` on a template-items or joins-table select is used two ways in
 * packing-composition.ts: terminal (hides/personal/status/joins reads — awaited directly) and
 * chained into `.orderBy(...)` (the two template-items reads, in getPackingTemplate and the
 * `base` fetch inside getResolvedPackingList). A plain Promise supports both: `await` resolves
 * it directly, and `.orderBy` is just a normal method that happens to live on the object.
 */
function whereResult(rows: unknown[] = []) {
  const promise = Promise.resolve(rows) as Promise<unknown[]> & { orderBy: () => Promise<unknown[]> };
  promise.orderBy = async () => rows;
  return promise;
}

vi.mock("../client", () => ({
  dbAdmin: {
    select: vi.fn(() => ({
      from: vi.fn(() => ({
        where: vi.fn(() => whereResult([])),
        innerJoin: vi.fn(() => ({ where: vi.fn(async () => []) })),
      })),
    })),
    insert: vi.fn(() => ({
      values: vi.fn((values: unknown) => ({
        onConflictDoNothing: (opts: unknown) => mockOnConflictDoNothing(values, opts),
        onConflictDoUpdate: (opts: unknown) => mockOnConflictDoUpdate(values, opts),
      })),
    })),
    delete: vi.fn(() => ({
      where: (condition: unknown) => mockDeleteWhere(condition),
    })),
  },
}));

import {
  getPackingTemplate,
  getResolvedPackingList,
  hidePackingItem,
  joinPackingSource,
  leavePackingSource,
  listPackingSources,
  setPackingItemStatus,
  unhidePackingItem,
} from "./packing-composition";

beforeEach(() => {
  vi.clearAllMocks();
});

describe("getResolvedPackingList", () => {
  it("passes the caller's org into the shelter resolver, not just their user id", async () => {
    // Without this, a caller active in two orgs could have org A's packing list filtered
    // by a shelter assignment from org B — the leak Task 6's review caught.
    const { resolveShelterType } = await import("./shelter-preference");
    await getResolvedPackingList({ supabaseUserId: "u1", orgId: "o1", year: 2026 });
    expect(resolveShelterType).toHaveBeenCalledWith(
      expect.objectContaining({ supabaseUserId: "u1", orgId: "o1", year: 2026 }),
    );
  });

  it("returns an empty list rather than throwing for an anonymous caller with no org", async () => {
    await expect(getResolvedPackingList({ year: 2026 })).resolves.toEqual([]);
  });
});

describe("getPackingTemplate", () => {
  it("resolves without throwing now that the base query carries an explicit curated-only filter", async () => {
    await expect(getPackingTemplate(null)).resolves.toEqual([]);
  });
});

describe("hidePackingItem", () => {
  it("upserts a hide row, ignoring a duplicate rather than erroring", async () => {
    await hidePackingItem("u1", "water/reusable-water-bottle");
    expect(mockOnConflictDoNothing).toHaveBeenCalledWith(
      { supabaseUserId: "u1", slug: "water/reusable-water-bottle" },
      expect.objectContaining({ target: expect.any(Array) }),
    );
  });
});

describe("unhidePackingItem", () => {
  it("deletes the caller's hide row for the slug", async () => {
    await unhidePackingItem("u1", "water/reusable-water-bottle");
    expect(mockDeleteWhere).toHaveBeenCalledTimes(1);
  });
});

describe("setPackingItemStatus", () => {
  it("upserts the status, updating on conflict rather than erroring on a second call", async () => {
    await setPackingItemStatus("u1", "water/reusable-water-bottle", 2026, "packed");
    expect(mockOnConflictDoUpdate).toHaveBeenCalledWith(
      { supabaseUserId: "u1", slug: "water/reusable-water-bottle", year: 2026, status: "packed" },
      expect.objectContaining({
        target: expect.any(Array),
        set: expect.objectContaining({ status: "packed" }),
      }),
    );
  });
});

describe("joinPackingSource", () => {
  it("upserts a join row, ignoring a duplicate rather than erroring", async () => {
    await joinPackingSource("u1", "community");
    expect(mockOnConflictDoNothing).toHaveBeenCalledWith(
      { supabaseUserId: "u1", sourceList: "community" },
      expect.objectContaining({ target: expect.any(Array) }),
    );
  });
});

describe("leavePackingSource", () => {
  it("deletes the caller's join row for the source", async () => {
    await leavePackingSource("u1", "community");
    expect(mockDeleteWhere).toHaveBeenCalledTimes(1);
  });
});

describe("listPackingSources", () => {
  it("reports every joinable source as not joined when the caller has joined none", async () => {
    await expect(listPackingSources("u1")).resolves.toEqual([{ source: "community", joined: false }]);
  });
});
```

- [ ] **Step 8: Run the test**

Run: `pnpm vitest run packages/db/src/queries/packing-composition.test.ts --pool=forks`
Expected: PASS, all tests green.

- [ ] **Step 9: Typecheck and build**

Run: `pnpm --filter @playa-os/db run typecheck && pnpm --filter @playa-os/db run build`
Expected: both succeed.

- [ ] **Step 10: Commit**

```bash
git add packages/db/src/queries/packing-resolver.ts packages/db/src/queries/packing-resolver.test.ts packages/db/src/queries/packing-composition.ts packages/db/src/queries/packing-composition.test.ts
git commit -m "feat(db): filter the resolved packing list by joined sources"
```

---

### Task 6: RLS integration coverage

**Files:**
- Modify: `packages/db/src/__tests__/packing-template-rls.integration.test.ts`

**Interfaces:**
- Consumes: `packingTemplateSourceJoinsUser` (Task 1), `getResolvedPackingList` (Task 5, already-built).

This is the only way to prove the join-based filtering in `getResolvedPackingList` is correct end-to-end — a mocked unit test can show the right Drizzle helpers get called, but only a real Postgres query proves the `OR` / `inArray` combination actually returns the right rows (ADR-061 precedent: static reading cannot distinguish a working filter from a broken one).

- [ ] **Step 1: Add source-join RLS coverage, mirroring the existing `packing_template_hides_user` block**

In `packages/db/src/__tests__/packing-template-rls.integration.test.ts`, add two new `let` declarations near the top of the `describe` block (alongside `hideUserAId`/`hideUserBId`):

```ts
  let joinAId: string;
  let joinBId: string;
```

In `beforeAll`, after the `packing_template_hides_user` seed block, add:

```ts
    // Seed packing_template_source_joins_user: user A joins 'community', user B does not
    const joinARows = await dbAdmin.execute<{ id: string }>(sql`
      INSERT INTO packing_template_source_joins_user (supabase_user_id, source_list)
      VALUES (${userAId}, 'community')
      ON CONFLICT (supabase_user_id, source_list) DO UPDATE SET supabase_user_id = EXCLUDED.supabase_user_id
      RETURNING id
    `);
    joinAId = joinARows[0].id;
```

Note user B deliberately gets no join row — the cross-user isolation tests below need one joined party and one not.

In `afterAll`, add before the `hideUserAId`/`hideUserBId` deletes:

```ts
    if (joinAId) await dbAdmin.execute(sql`DELETE FROM packing_template_source_joins_user WHERE id = ${joinAId}`);
```

Add a new section after the `packing_template_hides_user` block (before the `packing_item_status` section comment):

```ts
  // ---------------------------------------------------------------------------
  // packing_template_source_joins_user: user-scoped source joins
  // ---------------------------------------------------------------------------

  it("packing_template_source_joins_user: same-user SELECT returns the row", async () => {
    const token = buildRlsToken({ supabaseUserId: userAId, orgId: orgAId });
    const rows = await dbRls.rls(token, (tx) =>
      tx.execute(sql`SELECT id FROM packing_template_source_joins_user WHERE id = ${joinAId}`),
    );
    expect(rows.length).toBe(1);
    expect(rows[0]?.id).toBe(joinAId);
  });

  it("packing_template_source_joins_user: cross-user SELECT is blocked by RLS", async () => {
    const token = buildRlsToken({ supabaseUserId: userBId, orgId: orgBId });
    const rows = await dbRls.rls(token, (tx) =>
      tx.execute(sql`SELECT id FROM packing_template_source_joins_user WHERE id = ${joinAId}`),
    );
    expect(rows.length).toBe(0);
  });

  it("packing_template_source_joins_user: same-user INSERT succeeds", async () => {
    const token = buildRlsToken({ supabaseUserId: userBId, orgId: orgBId });
    await dbRls.rls(token, (tx) =>
      tx.execute(sql`
        INSERT INTO packing_template_source_joins_user (supabase_user_id, source_list)
        VALUES (${userBId}, 'community')
        ON CONFLICT (supabase_user_id, source_list) DO NOTHING
      `),
    );

    const rows = await dbRls.rls(token, (tx) =>
      tx.execute(sql`SELECT id FROM packing_template_source_joins_user WHERE supabase_user_id = ${userBId}`),
    );
    expect(rows.length).toBe(1);

    // Clean up — this row is user B's, not part of the shared fixture cleaned up in afterAll.
    await dbAdmin.execute(sql`DELETE FROM packing_template_source_joins_user WHERE supabase_user_id = ${userBId}`);
  });

  it("packing_template_source_joins_user: cross-user INSERT is rejected by WITH CHECK", async () => {
    const token = buildRlsToken({ supabaseUserId: userAId, orgId: orgAId });

    let wasRejected = false;
    try {
      await dbRls.rls(token, (tx) =>
        tx.execute(sql`
          INSERT INTO packing_template_source_joins_user (supabase_user_id, source_list)
          VALUES (${userBId}, 'community')
        `),
      );
    } catch {
      wasRejected = true;
    }

    expect(wasRejected).toBe(true);
  });
```

- [ ] **Step 2: Add a real end-to-end join-filtering test**

`getResolvedPackingList` isn't mocked in this file (unlike `packing-composition.test.ts`) — it runs for real here, so this is the one place that can prove the SQL filtering in Task 5 Step 5 actually works. Add this new `describe` block at the end of the file, before the final closing of the outer `describe.skipIf`:

```ts
  // ---------------------------------------------------------------------------
  // getResolvedPackingList: joined sources actually change what's returned
  // ---------------------------------------------------------------------------

  describe("getResolvedPackingList — source filtering", () => {
    const communitySlug = `community-item-${SUFFIX}`;

    beforeAll(async () => {
      await dbAdmin.execute(sql`
        INSERT INTO packing_template_items (slug, category, name, source_list)
        VALUES (${communitySlug}, 'Test', 'Community-only test item', 'community')
        ON CONFLICT (slug) DO UPDATE SET source_list = EXCLUDED.source_list
      `);
    });

    afterAll(async () => {
      await dbAdmin.execute(sql`DELETE FROM packing_template_items WHERE slug = ${communitySlug}`);
    });

    it("includes a community item for a user who joined 'community'", async () => {
      const { getResolvedPackingList } = await import("../queries/packing-composition");
      const items = await getResolvedPackingList({ supabaseUserId: userAId, orgId: null, year: 2099 });
      expect(items.some((item) => item.slug === communitySlug)).toBe(true);
    });

    it("omits the same community item for a user who has not joined 'community'", async () => {
      const { getResolvedPackingList } = await import("../queries/packing-composition");
      const items = await getResolvedPackingList({ supabaseUserId: userBId, orgId: null, year: 2099 });
      expect(items.some((item) => item.slug === communitySlug)).toBe(false);
    });
  });
```

- [ ] **Step 3: Run the RLS suite**

Run: `pnpm test:rls`
Expected: all tests pass, including the new ones. This requires a local Supabase stack (Docker) — if unavailable, run `SKIP_RLS_TESTS=1` is NOT an acceptable substitute for verifying this task; escalate rather than skip if Docker genuinely cannot be brought up.

- [ ] **Step 4: Commit**

```bash
git add packages/db/src/__tests__/packing-template-rls.integration.test.ts
git commit -m "test(db): cover packing_template_source_joins_user RLS and end-to-end source filtering"
```

---

### Task 7: MCP read tool — `playaos_list_packing_sources`

**Files:**
- Modify: `packages/mcp/src/tools/public-read.ts`
- Modify: `packages/mcp/src/tools/public-read.test.ts`

**Interfaces:**
- Consumes: `listPackingSources` (Task 5), `JoinablePackingSource` (Task 1).
- Produces: MCP tool `playaos_list_packing_sources`.

- [ ] **Step 1: Add the tool**

In `packages/mcp/src/tools/public-read.ts`, change the import line:
```ts
import { currentBmYear, getResolvedPackingList, listListingsByOwner, SHELTER_TYPES } from "@playa-os/db";
```
to:
```ts
import {
  currentBmYear,
  getResolvedPackingList,
  type JoinablePackingSource,
  listListingsByOwner,
  listPackingSources,
  SHELTER_TYPES,
} from "@playa-os/db";
```

Add, after `playaos_my_packing_list`'s registration (before the function's closing `}`):

```ts
  // ─── playaos_list_packing_sources ──────────────────────────────────
  const PACKING_SOURCE_INFO: Record<JoinablePackingSource, { name: string; description: string }> = {
    community: {
      name: "Community list",
      description:
        "285 items from \"Burning Man Packing List\" by Jessie Newburn. More thorough than the curated base, " +
        "but not cited or reviewed the same way — some advice is stated as fact where sources disagree.",
    },
  };

  server.registerTool(
    "playaos_list_packing_sources",
    {
      title: "List packing-list sources",
      annotations: READS,
      description:
        "List the additional packing-list sources you can join, and whether you already have. The curated base " +
        "is always included in playaos_my_packing_list; joining a source here adds its items too. Requires your " +
        "personal account (a pk_user_* API key or an OAuth connector).",
      inputSchema: {},
      _meta: requiredAccountToolMeta(),
    },
    (_input, extra) =>
      withAccount(extra, (account) =>
        safeHandler(async () => {
          const states = await listPackingSources(account.supabaseUserId);
          const sources = states.map((s) => ({ source: s.source, joined: s.joined, ...PACKING_SOURCE_INFO[s.source] }));
          return { sources };
        }),
      ),
  );
```

- [ ] **Step 2: Update the tool-list test**

In `packages/mcp/src/tools/public-read.test.ts`, add `listPackingSources` to the `vi.mock("@playa-os/db", ...)` factory:

```ts
const mockListListingsByOwner = vi.fn();
const mockGetResolvedPackingList = vi.fn();
const mockListPackingSources = vi.fn();

vi.mock("@playa-os/db", () => ({
  SHELTER_TYPES: ["rv", "shiftpod", "tent", "hexayurt", "other", "car", "truck", "van", "trailer"],
  currentBmYear: () => 2026,
  listListingsByOwner: (...a: unknown[]) => mockListListingsByOwner(...a),
  getResolvedPackingList: (...a: unknown[]) => mockGetResolvedPackingList(...a),
  listPackingSources: (...a: unknown[]) => mockListPackingSources(...a),
}));
```

Add `"playaos_list_packing_sources"` to `READ_TOOLS`:
```ts
const READ_TOOLS: Array<[string, Record<string, unknown>]> = [
  ["playaos_my_listings", {}],
  ["playaos_my_packing_list", {}],
  ["playaos_list_packing_sources", {}],
];
```

In the two `it.each(READ_TOOLS)` tests, add `mockListPackingSources.mockResolvedValue([])` to the first one's setup, and add `expect(mockListPackingSources).not.toHaveBeenCalled();` to the second one's assertions, alongside the existing mocks.

Update the tool-registration-count test:
```ts
    expect(names).toEqual(["playaos_my_listings", "playaos_my_packing_list"]);
```
to:
```ts
    expect(names).toEqual(["playaos_list_packing_sources", "playaos_my_listings", "playaos_my_packing_list"]);
```
(alphabetical, since the test sorts the keys — verify this against the actual sorted output when you run the test in Step 3, and correct the literal array if the sort order differs from this guess).

Add a new test at the end of the file:

```ts
it("list_packing_sources returns the caller's join state, enriched with display info", async () => {
  mockListPackingSources.mockResolvedValue([{ source: "community", joined: true }]);
  const r = await callTool(makeServer(), "playaos_list_packing_sources", {}, AUTHED);
  expect(mockListPackingSources).toHaveBeenCalledWith(USER);
  expect(r.isError).toBeFalsy();
  expect(payload(r)).toMatchObject({
    sources: [{ source: "community", joined: true, name: "Community list" }],
  });
});
```

- [ ] **Step 3: Run the test**

Run: `pnpm vitest run packages/mcp/src/tools/public-read.test.ts --pool=forks`
Expected: PASS. If the registration-count array's order doesn't match what you wrote in Step 2, fix the literal array to match the actual failure output (the test itself tells you the real sorted order) — do not change the sort call in the test.

- [ ] **Step 4: Typecheck**

Run: `pnpm --filter @playaos/mcp run typecheck`
Expected: passes with no errors.

- [ ] **Step 5: Commit**

```bash
git add packages/mcp/src/tools/public-read.ts packages/mcp/src/tools/public-read.test.ts
git commit -m "feat(mcp): add playaos_list_packing_sources"
```

---

### Task 8: MCP write tools — join and leave

**Files:**
- Modify: `packages/mcp/src/tools/public-write.ts`
- Modify: `packages/mcp/src/tools/public-write.test.ts`
- Modify: `packages/mcp/src/tools/annotations.test.ts`
- Modify: `packages/mcp/src/tools/hosted-security.test.ts`

**Interfaces:**
- Consumes: `joinPackingSource`, `leavePackingSource` (Task 5), `JOINABLE_PACKING_SOURCES` (Task 1).
- Produces: MCP tools `playaos_join_packing_source`, `playaos_leave_packing_source`.

- [ ] **Step 1: Add the tools**

In `packages/mcp/src/tools/public-write.ts`, change the import line:
```ts
import {
  createListing,
  createPersonalItem,
  currentBmYear,
  hidePackingItem,
  PACKING_ITEM_STATUSES,
  setPackingItemStatus,
  unhidePackingItem,
  voteOnCatalogItem,
} from "@playa-os/db";
```
to:
```ts
import {
  createListing,
  createPersonalItem,
  currentBmYear,
  hidePackingItem,
  joinPackingSource,
  JOINABLE_PACKING_SOURCES,
  leavePackingSource,
  PACKING_ITEM_STATUSES,
  setPackingItemStatus,
  unhidePackingItem,
  voteOnCatalogItem,
} from "@playa-os/db";
```

Add, after `playaos_unhide_packing_item`'s registration (before the function's closing `}`):

```ts
  // ─── playaos_join_packing_source ────────────────────────────────────
  server.registerTool(
    "playaos_join_packing_source",
    {
      title: "Add a packing-list source to your list",
      annotations: UPDATES,
      description:
        "Opt into an additional packing-list source so its items appear in playaos_my_packing_list alongside " +
        "the curated base. See playaos_list_packing_sources for what's available. Requires OAuth or a personal " +
        "pk_user_* API key.",
      inputSchema: {
        source: z.enum(JOINABLE_PACKING_SOURCES),
      },
      _meta: requiredAccountToolMeta(),
    },
    (input, extra) =>
      withAccountWrite(extra, (account) =>
        safeHandler(async () => {
          await joinPackingSource(account.supabaseUserId, input.source);
          return { ok: true };
        }),
      ),
  );

  // ─── playaos_leave_packing_source ───────────────────────────────────
  server.registerTool(
    "playaos_leave_packing_source",
    {
      title: "Remove a packing-list source from your list",
      annotations: UPDATES,
      description:
        "Undo playaos_join_packing_source — that source's items stop appearing in playaos_my_packing_list. " +
        "Requires OAuth or a personal pk_user_* API key.",
      inputSchema: {
        source: z.enum(JOINABLE_PACKING_SOURCES),
      },
      _meta: requiredAccountToolMeta(),
    },
    (input, extra) =>
      withAccountWrite(extra, (account) =>
        safeHandler(async () => {
          await leavePackingSource(account.supabaseUserId, input.source);
          return { ok: true };
        }),
      ),
  );
```

- [ ] **Step 2: Update the write-tools test**

In `packages/mcp/src/tools/public-write.test.ts`, add mocks:
```ts
const mockJoinPackingSource = vi.fn();
const mockLeavePackingSource = vi.fn();

vi.mock("@playa-os/db", () => ({
  currentBmYear: () => 2026,
  PACKING_ITEM_STATUSES: ["have", "need", "nope", "packed"],
  JOINABLE_PACKING_SOURCES: ["community"],
  createListing: (...a: unknown[]) => mockCreateListing(...a),
  voteOnCatalogItem: (...a: unknown[]) => mockVote(...a),
  createPersonalItem: (...a: unknown[]) => mockCreatePersonalItem(...a),
  hidePackingItem: (...a: unknown[]) => mockHidePackingItem(...a),
  unhidePackingItem: (...a: unknown[]) => mockUnhidePackingItem(...a),
  setPackingItemStatus: (...a: unknown[]) => mockSetPackingItemStatus(...a),
  joinPackingSource: (...a: unknown[]) => mockJoinPackingSource(...a),
  leavePackingSource: (...a: unknown[]) => mockLeavePackingSource(...a),
}));
```
(add the two new `const mock... = vi.fn();` declarations alongside the existing ones, above this block).

Add to `WRITE_TOOLS`:
```ts
  ["playaos_join_packing_source", { source: "community" }],
  ["playaos_leave_packing_source", { source: "community" }],
```

Add two new tests, matching the existing hide/unhide test shape:

```ts
it("join_packing_source requires a key and otherwise joins the source for the account", async () => {
  const anon = await callTool(makeServer(), "playaos_join_packing_source", { source: "community" }, ANON);
  expect(anon.isError).toBe(true);
  expect(mockJoinPackingSource).not.toHaveBeenCalled();

  mockJoinPackingSource.mockResolvedValue(undefined);
  await callTool(makeServer(), "playaos_join_packing_source", { source: "community" }, AUTHED);
  expect(mockJoinPackingSource).toHaveBeenCalledWith("11111111-1111-4111-8111-111111111111", "community");
});

it("leave_packing_source requires a key and otherwise leaves the source for the account", async () => {
  const anon = await callTool(makeServer(), "playaos_leave_packing_source", { source: "community" }, ANON);
  expect(anon.isError).toBe(true);
  expect(mockLeavePackingSource).not.toHaveBeenCalled();

  mockLeavePackingSource.mockResolvedValue(undefined);
  await callTool(makeServer(), "playaos_leave_packing_source", { source: "community" }, AUTHED);
  expect(mockLeavePackingSource).toHaveBeenCalledWith("11111111-1111-4111-8111-111111111111", "community");
});
```

Add to the read-only-key rejection test's assertions:
```ts
    expect(mockHidePackingItem).not.toHaveBeenCalled();
    expect(mockUnhidePackingItem).not.toHaveBeenCalled();
    expect(mockJoinPackingSource).not.toHaveBeenCalled();
    expect(mockLeavePackingSource).not.toHaveBeenCalled();
  });
});
```

- [ ] **Step 3: Run the write-tools test**

Run: `pnpm vitest run packages/mcp/src/tools/public-write.test.ts --pool=forks`
Expected: PASS, all tests green.

- [ ] **Step 4: Update the two tool-count guard tests**

In `packages/mcp/src/tools/annotations.test.ts`, add `JOINABLE_PACKING_SOURCES` to the `vi.mock("@playa-os/db", ...)` factory:
```ts
vi.mock("@playa-os/db", () => ({
  SHELTER_TYPES: ["rv", "shiftpod", "tent", "hexayurt", "other", "car", "truck", "van", "trailer"],
  PACKING_ITEM_STATUSES: ["have", "need", "nope", "packed"],
  JOINABLE_PACKING_SOURCES: ["community"],
}));
```

Run: `pnpm vitest run packages/mcp/src/tools/annotations.test.ts --pool=forks`
This will fail on the `registers every tool surface` count assertion (currently `toBe(33)`) — read the actual failure output for the real count (expect 36: +1 for `playaos_list_packing_sources`, +2 for `playaos_join_packing_source`/`playaos_leave_packing_source`) and update the literal:
```ts
    expect(names.length, "expected all tool surfaces to register").toBe(36);
```
Re-run to confirm it passes.

In `packages/mcp/src/tools/hosted-security.test.ts`, add the same mock entry:
```ts
vi.mock("@playa-os/db", () => ({
  SHELTER_TYPES: ["rv", "shiftpod", "tent", "hexayurt", "other", "car", "truck", "van", "trailer"],
  PACKING_ITEM_STATUSES: ["have", "need", "nope", "packed"],
  JOINABLE_PACKING_SOURCES: ["community"],
}));
```

Run: `pnpm vitest run packages/mcp/src/tools/hosted-security.test.ts --pool=forks`
Update the comment and literal (currently `toHaveLength(23)`) the same way — expect 26:
```ts
    // Bumped to 26: playaos_list_packing_sources (read) and playaos_join_packing_source /
    // playaos_leave_packing_source (write) were added so the resolved packing list's opt-in
    // sources are discoverable and actionable, not just readable.
    expect(Object.keys(tools)).toHaveLength(26);
```
Re-run to confirm it passes.

- [ ] **Step 5: Typecheck and build**

Run: `pnpm --filter @playa-os/db run build && pnpm --filter @playaos/mcp run build`
Expected: both succeed (the mcp package must rebuild against the db package's new exports before its own typecheck/tests relying on the built `@playa-os/db` package see them — packages/mcp's tests mock `@playa-os/db` directly, so this is mainly to confirm the real build wires cleanly, matching how earlier tasks in this feature's predecessor plan verified builds).

Run: `pnpm --filter @playaos/mcp run typecheck`
Expected: passes with no errors.

- [ ] **Step 6: Commit**

```bash
git add packages/mcp/src/tools/public-write.ts packages/mcp/src/tools/public-write.test.ts packages/mcp/src/tools/annotations.test.ts packages/mcp/src/tools/hosted-security.test.ts
git commit -m "feat(mcp): add playaos_join_packing_source and playaos_leave_packing_source"
```

---

### Task 9: Connector manifests and docs

**Files:**
- Modify: `docs/connectors/playaos-public.connector.json`
- Modify: `docs/connectors/playaos-public.chatgpt-app.json`
- Modify: `docs/connectors/claude.md`
- Modify: `docs/connectors/chatgpt.md`

**Interfaces:**
- Consumes: nothing new — this task only documents the three tools Tasks 7–8 already registered.

`services/api/app/mcp/connector-descriptors.test.ts` (already in the repo, unmodified by this plan) fails if these manifests don't list exactly the tools the live server registers — that test is this task's verification, not a new one to write.

- [ ] **Step 1: Update `playaos-public.connector.json`**

Add three entries to the `tools` array, after `"playaos_hide_packing_item"` / before `"playaos_unhide_packing_item"` and after it respectively — exact placement doesn't matter to the test (it sorts before comparing), but keep related tools adjacent for human readability:

```json
    { "name": "playaos_list_packing_sources", "title": "List packing-list sources", "auth": "oauth|pk_user_" },
```
placed near `playaos_my_packing_list`, and:
```json
    {
      "name": "playaos_join_packing_source",
      "title": "Add a packing-list source to your list",
      "auth": "oauth|pk_user_"
    },
    {
      "name": "playaos_leave_packing_source",
      "title": "Remove a packing-list source from your list",
      "auth": "oauth|pk_user_"
    },
```
placed near `playaos_hide_packing_item` / `playaos_unhide_packing_item`.

- [ ] **Step 2: Update `playaos-public.chatgpt-app.json`**

Add the same three tool names to the `authentication.authenticatedTools` array (anywhere in the list — order doesn't matter to the test, but group with the other packing tools for readability):
```json
      "playaos_list_packing_sources",
      "playaos_join_packing_source",
      "playaos_leave_packing_source",
```

Add the same three as full entries in the `tools` array, matching the existing `widget: null` shape for non-widget tools:
```json
    {
      "name": "playaos_list_packing_sources",
      "title": "List packing-list sources",
      "auth": "oauth|pk_user_",
      "widget": null
    },
    {
      "name": "playaos_join_packing_source",
      "title": "Add a packing-list source to your list",
      "auth": "oauth|pk_user_",
      "widget": null
    },
    {
      "name": "playaos_leave_packing_source",
      "title": "Remove a packing-list source from your list",
      "auth": "oauth|pk_user_",
      "widget": null
    },
```

- [ ] **Step 3: Update the prose docs**

In `docs/connectors/claude.md` and `docs/connectors/chatgpt.md`, add three rows to the tools table (in both files, matching the existing `| \`tool_name\` | Purpose |` format), near the existing packing rows:

```
| `playaos_list_packing_sources` | List additional packing-list sources you can join |
| `playaos_join_packing_source` | Opt into an additional packing-list source |
| `playaos_leave_packing_source` | Opt out of a packing-list source you joined |
```

- [ ] **Step 4: Run the connector-descriptor guard test**

Run: `pnpm --filter @playa-os/db run build && pnpm --filter @playaos/mcp run build` (rebuild both packages so the real server registration reflects Tasks 5–8's changes).
Run: `pnpm vitest run services/api/app/mcp/connector-descriptors.test.ts --pool=forks`
Expected: PASS, all tests green — this proves the manifests list exactly the tools the live server registers, with correct titles and auth labels.

- [ ] **Step 5: Commit**

```bash
git add docs/connectors/playaos-public.connector.json docs/connectors/playaos-public.chatgpt-app.json docs/connectors/claude.md docs/connectors/chatgpt.md
git commit -m "docs: list the packing-source tools in the connector manifests"
```

---

### Task 10: Document the extension

**Files:**
- Modify: `docs/decisions/071-packing-list-composition.md`
- Modify: `CLAUDE.md`

**Interfaces:**
- Consumes: nothing — documentation only.

- [ ] **Step 1: Add a new section to ADR-071**

In `docs/decisions/071-packing-list-composition.md`, add a new subsection immediately after `### Shelter inference` and before `### Content rebuild, not an edit`:

```markdown
### Joinable sources (2026-08-09 extension)

The curated base was deliberately narrower than the 285-item list it replaced (see "Content
rebuild, not an edit" below) — thoroughness was traded for citations and a single
non-contradictory voice. That trade isn't free: the old list covered more ground.

Rather than re-litigating that trade, `packing_template_items` gained a `source_list` column
(`'curated'`, always included, or `'community'`, opt-in) and a per-user join table
(`packing_template_source_joins_user`, same shape as the hides tables). Joining `'community'`
re-adds the old 285-item list — the exact frozen data at
`packages/db/src/seed/packing-template/community-source.ts` — as an additional, clearly
labeled (`sourceList: "community"` on every resolved item) source, not a replacement. No dedup
between curated and community items: a caller who joins both may see the same idea worded two
ways, and can hide either individually via `playaos_hide_packing_item`.

This is per-user only. Org-level source joins (a camp admin opting the whole camp in) would
follow the same `_org` / `_user` table-pair pattern the hides already use, but nothing has
asked for it yet.
```

Add a bullet to `## Consequences`, after the existing `playaos_my_packing_list` bullet:

```markdown
- Joining `community` (`playaos_join_packing_source`) roughly triples a caller's resolved list
  (70 → up to 362 items) with no attempt to reconcile near-duplicates against the curated set.
  Every resolved item's `sourceList` field says which source it came from, so a client can
  render the distinction rather than presenting all items with equal confidence.
```

- [ ] **Step 2: Add a pointer in CLAUDE.md**

In `CLAUDE.md`, find the line starting `- **Packing list is composed at read time, not copied at seed time (ADR-071).**` and add one sentence to the end of it (before the closing period of the paragraph, or as a trailing clause):

```
 A caller can also join the opt-in `'community'` source (`packing_template_source_joins_user`) to add a second, less rigorously cited list on top of the curated base — `playaos_list_packing_sources` / `playaos_join_packing_source` / `playaos_leave_packing_source`.
```

- [ ] **Step 3: Commit**

```bash
git add docs/decisions/071-packing-list-composition.md CLAUDE.md
git commit -m "docs: record the joinable packing-template sources extension"
```
