# Three-Layer Packing List with Shelter-Aware Defaults — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the copy-on-seed packing list with a curated global base table composed at read time against camp and personal layers, filtered by the caller's shelter type.

**Architecture:** A new `packing_template_items` table holds the curated, cited, shelter-tagged base. Camp (`packing_list_items`) and personal (`personal_items`) layers add, hide, and override entries against it by stable slug. A pure resolver merges the three and applies the shelter filter; MCP tools, the portal member page, and the public API all call it. A one-time migration folds each existing camp's frozen copy into the new model.

**Tech Stack:** Drizzle ORM on Supabase Postgres, Vitest, Hono MCP tools (`@playaos/mcp`), Next.js App Router.

## Global Constraints

- Shelter type values are exactly `rv`, `shiftpod`, `tent`, `hexayurt`, `other`, `car`, `truck`, `van`, `trailer` — the existing `shelters_shelter_type_check` set. Do not add or rename values.
- Every tenant-scoped query filters by `org_id`, including JOIN conditions, not only the `WHERE` clause.
- `dbAdmin` bypasses RLS; `dbRls` enforces it. New tables get real RLS policies and runtime coverage via `pnpm test:rls`, not only a static policy read (ADR-061).
- Biome: 2 spaces, 120 cols, double quotes, semicolons, trailing commas.
- No `any`. Prefer `interface` for object types. Avoid `!`.
- No `Co-Authored-By` lines in commits.
- Do not add `.op(...)` operator classes to composite indexes — prod uses type defaults.
- Any new workspace package needs `"typecheck": "tsc --noEmit"` or `src/__tests__/no-untypechecked-packages.test.ts` fails. No new packages are created by this plan.
- Slugs are lowercase, `category-segment/item-segment`, ASCII, `[a-z0-9-]` plus one `/`.

---

## File Structure

**Created:**
- `packages/db/src/schema/packing-template.ts` — the three new tables. Separate from `packing.ts`, which is already 340+ lines and owns the org/personal domain.
- `packages/db/src/seed/packing-template/generator.ts` — builds template rows from the source data.
- `packages/db/src/seed/packing-template/source.ts` — the researched item data.
- `packages/db/src/seed/packing-template/index.ts` — barrel + `seedPackingTemplate()`.
- `packages/db/src/queries/packing-resolver.ts` — the pure merge function. No DB access; takes arrays, returns arrays. This is what makes it unit-testable.
- `packages/db/src/queries/packing-composition.ts` — DB reads that feed the resolver.
- `packages/db/src/queries/shelter-preference.ts` — shelter inference.
- `supabase/migrations/<ts>_packing_template_composition.sql`
- `supabase/migrations/<ts>_packing_camp_copy_dedupe.sql`
- `scripts/packing-dedupe-dry-run.ts`
- `docs/decisions/065-packing-list-composition.md`

**Modified:**
- `packages/db/src/schema/schema.ts` — re-export the new tables.
- `packages/db/src/schema/packing.ts` — add `overrides_slug` to `packing_list_items` and `personal_items`; drop `personal_items.status`.
- `packages/mcp/src/tools/public.ts` — shelter param on `playaos_get_packing_template`.
- `packages/mcp/src/tools/public-read.ts` — add `playaos_my_resolved_packing_list`.
- `services/api/src/routes/public/packing-list.ts` — read the table, not the const.
- `apps/platform/src/app/orgs/new/actions.ts` and `scripts/seed-reviewer-demo.ts` — drop the `seedDefaultPackingList` call.

**Deleted (Task 12):** `packages/db/src/seed/default-packing-list.ts`, `seedDefaultPackingList` from `packages/db/src/seed/seed-org-lists.ts`.

---

## Task 1: Template table schema

**Files:**
- Create: `packages/db/src/schema/packing-template.ts`
- Modify: `packages/db/src/schema/schema.ts`
- Test: `packages/db/src/schema/packing-template.test.ts`

**Interfaces:**
- Consumes: nothing.
- Produces: `packingTemplateItems`, `packingTemplateHidesOrg`, `packingTemplateHidesUser`, `packingItemStatus` Drizzle tables; `SHELTER_TYPES` const array.

- [ ] **Step 1: Write the failing test**

```ts
// packages/db/src/schema/packing-template.test.ts
import { getTableConfig } from "drizzle-orm/pg-core";
import { describe, expect, it } from "vitest";

import { SHELTER_TYPES, packingItemStatus, packingTemplateItems } from "./packing-template";

describe("packing_template_items", () => {
  it("is global — it carries no org_id", () => {
    // The base layer is shared by every camp. An org_id here would silently
    // re-create the per-org copy this table exists to eliminate.
    const columns = getTableConfig(packingTemplateItems).columns.map((c) => c.name);
    expect(columns).not.toContain("org_id");
  });

  it("keys items by a unique slug, not only a uuid", () => {
    // Slug stability is what lets the base be regenerated without orphaning
    // hides, overrides, and status.
    const { uniqueConstraints } = getTableConfig(packingTemplateItems);
    const slugUnique = uniqueConstraints.some((u) => u.columns.map((c) => c.name).join(",") === "slug");
    expect(slugUnique).toBe(true);
  });

  it("constrains shelters to the shelters.shelter_type value set", () => {
    // Must stay in lockstep with shelters_shelter_type_check. A value here that the
    // shelters table rejects would tag items no member can ever match.
    expect([...SHELTER_TYPES].sort()).toEqual([
      "car",
      "hexayurt",
      "other",
      "rv",
      "shiftpod",
      "tent",
      "trailer",
      "truck",
      "van",
    ]);
  });
});

describe("packing_item_status", () => {
  it("is keyed by (supabase_user_id, slug, year)", () => {
    const { uniqueConstraints } = getTableConfig(packingItemStatus);
    const keys = uniqueConstraints.map((u) => u.columns.map((c) => c.name).join(","));
    expect(keys).toContain("supabase_user_id,slug,year");
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm vitest run packages/db/src/schema/packing-template.test.ts --pool=forks`
Expected: FAIL — cannot resolve `./packing-template`.

- [ ] **Step 3: Write the schema**

```ts
// packages/db/src/schema/packing-template.ts
import { sql } from "drizzle-orm";
import { check, index, integer, pgPolicy, pgTable, text, timestamp, unique, uuid } from "drizzle-orm/pg-core";

import { globalAccounts } from "./listings";
import { organizations } from "./organizations";

/**
 * The curated global packing base (see the 2026-08-08 composition spec).
 *
 * Deliberately has no `org_id`: this is the layer every camp and person composes
 * against, and a per-org column would reintroduce the frozen copy it replaces.
 */
export const SHELTER_TYPES = [
  "rv",
  "shiftpod",
  "tent",
  "hexayurt",
  "other",
  "car",
  "truck",
  "van",
  "trailer",
] as const;

export type ShelterType = (typeof SHELTER_TYPES)[number];

export const packingTemplateItems = pgTable(
  "packing_template_items",
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    /**
     * Stable natural key, e.g. "shelter/rebar-caps". Hides, overrides, and status
     * all reference this rather than `id`, because the generator rewrites `id` on
     * every regeneration and would orphan them.
     */
    slug: text().notNull(),
    category: text().notNull(),
    name: text().notNull(),
    notes: text(),
    /** Empty array means universal. A non-empty array restricts the item to those shelters. */
    shelters: text().array().notNull().default(sql`ARRAY[]::text[]`),
    qty: integer(),
    unit: text(),
    /** Cited where the claim is a quantity, a spec, or contested. Null for the self-evident. */
    source: text(),
    /** States a disagreement between sources instead of resolving it. */
    contested: text(),
    sortOrder: integer("sort_order").default(0).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
  },
  (table) => [
    unique("packing_template_items_slug_key").on(table.slug),
    index("idx_packing_template_category").on(table.category),
    pgPolicy("packing_template_items_select_all", {
      as: "permissive",
      for: "select",
      using: sql`true`,
    }),
  ],
);

/**
 * Two hide tables rather than one with a nullable owner: each policy is then a
 * plain equality check. A branching policy is the shape that produced the
 * deny-all incidents behind ADR-061.
 */
export const packingTemplateHidesOrg = pgTable(
  "packing_template_hides_org",
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    orgId: uuid("org_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    slug: text().notNull(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
  },
  (table) => [
    unique("packing_template_hides_org_key").on(table.orgId, table.slug),
    // FOR ALL, not FOR SELECT: a member has to be able to INSERT a hide row to hide an
    // item and DELETE it to un-hide. A select-only policy blocks the feature this table
    // exists for. The name is kept as "_select" even though the grant is broader, to
    // match the single-policy name Task 2's migration creates.
    pgPolicy("packing_template_hides_org_select", {
      as: "permissive",
      for: "all",
      to: ["authenticated"],
      using: sql`(org_id = current_org_id())`,
      withCheck: sql`(org_id = current_org_id())`,
    }),
  ],
);

export const packingTemplateHidesUser = pgTable(
  "packing_template_hides_user",
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    supabaseUserId: uuid("supabase_user_id")
      .notNull()
      .references(() => globalAccounts.id, { onDelete: "cascade" }),
    slug: text().notNull(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
  },
  (table) => [
    unique("packing_template_hides_user_key").on(table.supabaseUserId, table.slug),
    // FOR ALL for the same reason as packing_template_hides_org above.
    pgPolicy("packing_template_hides_user_select", {
      as: "permissive",
      for: "all",
      to: ["authenticated"],
      using: sql`(supabase_user_id = current_supabase_user_id())`,
      withCheck: sql`(supabase_user_id = current_supabase_user_id())`,
    }),
  ],
);

/**
 * The single status store. Keyed by slug so it works identically for a base item,
 * a camp add, and a personal add — camp and personal adds get synthetic slugs
 * ("camp:<uuid>" / "me:<uuid>").
 *
 * Year lives here and not on `personal_items` on purpose: a personal item is a
 * thing you own across years; only its status is per-year.
 */
export const packingItemStatus = pgTable(
  "packing_item_status",
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    supabaseUserId: uuid("supabase_user_id")
      .notNull()
      .references(() => globalAccounts.id, { onDelete: "cascade" }),
    slug: text().notNull(),
    year: integer().notNull(),
    status: text().default("need").notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
  },
  (table) => [
    unique("packing_item_status_user_slug_year_key").on(table.supabaseUserId, table.slug, table.year),
    index("idx_packing_item_status_user_year").on(table.supabaseUserId, table.year),
    // One FOR ALL policy, not a select/write split — a status row's owner needs read and
    // write through the same check, and Postgres would OR two permissive policies together
    // anyway, so a split bought no extra restriction, only an extra name to keep in sync.
    pgPolicy("packing_item_status_write_own", {
      as: "permissive",
      for: "all",
      to: ["authenticated"],
      using: sql`(supabase_user_id = current_supabase_user_id())`,
      withCheck: sql`(supabase_user_id = current_supabase_user_id())`,
    }),
    check("packing_item_status_status_check", sql`status = ANY (ARRAY['have','need','nope','packed']::text[])`),
  ],
);
```

- [ ] **Step 4: Re-export from the schema barrel**

Add to `packages/db/src/schema/schema.ts`, alongside the existing `export * from "./packing";`:

```ts
export * from "./packing-template";
```

- [ ] **Step 5: Run test to verify it passes**

Run: `pnpm vitest run packages/db/src/schema/packing-template.test.ts --pool=forks`
Expected: PASS, 4 tests.

- [ ] **Step 6: Commit**

```bash
git add packages/db/src/schema/packing-template.ts packages/db/src/schema/packing-template.test.ts packages/db/src/schema/schema.ts
git commit -m "feat(db): add packing template, hide, and status tables"
```

---

## Task 2: The migration for the new tables

**Files:**
- Create: `supabase/migrations/<timestamp>_packing_template_composition.sql`
- Test: `packages/db/src/schema/packing-template-migration.test.ts`

**Interfaces:**
- Consumes: table definitions from Task 1.
- Produces: the tables in the database. Nothing in TypeScript.

- [ ] **Step 1: Create the migration file**

Run: `supabase migration new packing_template_composition`

- [ ] **Step 2: Write the failing test**

```ts
// packages/db/src/schema/packing-template-migration.test.ts
import { describe, expect, it } from "vitest";

import { globSync, readFileSync } from "node:fs";
import { join } from "node:path";

const [file] = globSync("supabase/migrations/*_packing_template_composition.sql", {
  cwd: join(import.meta.dirname, "../../../.."),
});
const sql = readFileSync(join(import.meta.dirname, "../../../..", file), "utf8");

describe("packing template migration", () => {
  it("enables RLS on all three owner-scoped tables", () => {
    // A table created without ENABLE ROW LEVEL SECURITY has its policies ignored
    // entirely — the policy text below would read as protection while granting all.
    for (const table of ["packing_template_hides_org", "packing_template_hides_user", "packing_item_status"]) {
      expect(sql).toMatch(new RegExp(`ALTER TABLE public\\.${table}\\s+ENABLE ROW LEVEL SECURITY`, "i"));
    }
  });

  it("declares the slug unique constraint that identity depends on", () => {
    expect(sql).toMatch(/packing_template_items_slug_key/);
  });
});
```

- [ ] **Step 3: Run test to verify it fails**

Run: `pnpm vitest run packages/db/src/schema/packing-template-migration.test.ts --pool=forks`
Expected: FAIL — the migration file is empty.

- [ ] **Step 4: Write the migration**

```sql
-- Three-layer packing list: the curated global base, per-owner hides, and unified status.
--
-- packing_template_items has no org_id on purpose. It is the layer every camp and person
-- composes against; a per-org column would recreate the frozen per-org copy that
-- seedDefaultPackingList produced and that this design removes.
--
-- Identity is `slug`, not `id`. The generator rewrites ids on every regeneration, so any
-- hide, override, or status keyed to an id would be orphaned the first time the base is
-- rebuilt. The unique constraint on slug is therefore load-bearing, not hygiene.

set lock_timeout = '2s';
set statement_timeout = '60s';

CREATE TABLE public.packing_template_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug text NOT NULL,
  category text NOT NULL,
  name text NOT NULL,
  notes text,
  shelters text[] NOT NULL DEFAULT ARRAY[]::text[],
  qty integer,
  unit text,
  source text,
  contested text,
  sort_order integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT packing_template_items_slug_key UNIQUE (slug)
);

CREATE INDEX idx_packing_template_category ON public.packing_template_items (category);

-- The base list is public reference data — the marketing site serves it anonymously today
-- via /api/public/packing-list, so SELECT is open and there is no write policy. Writes go
-- through dbAdmin in the seeder.
ALTER TABLE public.packing_template_items ENABLE ROW LEVEL SECURITY;
CREATE POLICY packing_template_items_select_all ON public.packing_template_items FOR SELECT USING (true);

-- Two hide tables rather than one with a nullable owner, so each policy stays a plain
-- equality check. A branching policy over a nullable owner is the shape that produced the
-- deny-all policies behind ADR-061.
CREATE TABLE public.packing_template_hides_org (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES public.organizations (id) ON DELETE CASCADE,
  slug text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT packing_template_hides_org_key UNIQUE (org_id, slug)
);

ALTER TABLE public.packing_template_hides_org ENABLE ROW LEVEL SECURITY;
CREATE POLICY packing_template_hides_org_select ON public.packing_template_hides_org
  FOR ALL TO authenticated
  USING (org_id = current_org_id())
  WITH CHECK (org_id = current_org_id());

CREATE TABLE public.packing_template_hides_user (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  supabase_user_id uuid NOT NULL REFERENCES public.global_accounts (id) ON DELETE CASCADE,
  slug text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT packing_template_hides_user_key UNIQUE (supabase_user_id, slug)
);

ALTER TABLE public.packing_template_hides_user ENABLE ROW LEVEL SECURITY;
CREATE POLICY packing_template_hides_user_select ON public.packing_template_hides_user
  FOR ALL TO authenticated
  USING (supabase_user_id = current_supabase_user_id())
  WITH CHECK (supabase_user_id = current_supabase_user_id());

-- One status store for all three layers. Camp and personal adds get synthetic slugs
-- ("camp:<uuid>" / "me:<uuid>") so a single key shape covers every item source.
CREATE TABLE public.packing_item_status (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  supabase_user_id uuid NOT NULL REFERENCES public.global_accounts (id) ON DELETE CASCADE,
  slug text NOT NULL,
  year integer NOT NULL,
  status text NOT NULL DEFAULT 'need',
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT packing_item_status_user_slug_year_key UNIQUE (supabase_user_id, slug, year),
  CONSTRAINT packing_item_status_status_check CHECK (status = ANY (ARRAY['have','need','nope','packed']::text[]))
);

CREATE INDEX idx_packing_item_status_user_year ON public.packing_item_status (supabase_user_id, year);

ALTER TABLE public.packing_item_status ENABLE ROW LEVEL SECURITY;
-- Named _write_own, not _select_own: the grant is FOR ALL, and a name promising
-- read-only on a policy that also permits write is the kind of mismatch a later
-- reader trusts at face value.
CREATE POLICY packing_item_status_write_own ON public.packing_item_status
  FOR ALL TO authenticated
  USING (supabase_user_id = current_supabase_user_id())
  WITH CHECK (supabase_user_id = current_supabase_user_id());

-- Shelter preference for people with no camp assignment to infer from (the marketing
-- dashboard has no org context). Constrained to the same value set as shelters.shelter_type.
ALTER TABLE public.global_accounts ADD COLUMN preferred_shelter text;
ALTER TABLE public.global_accounts ADD CONSTRAINT global_accounts_preferred_shelter_check
  CHECK (preferred_shelter IS NULL OR preferred_shelter = ANY (
    ARRAY['rv','shiftpod','tent','hexayurt','other','car','truck','van','trailer']::text[]
  ));

GRANT SELECT ON TABLE public.packing_template_items TO anon, authenticated, service_role;
```

- [ ] **Step 5: Run test to verify it passes**

Run: `pnpm vitest run packages/db/src/schema/packing-template-migration.test.ts --pool=forks`
Expected: PASS, 2 tests.

- [ ] **Step 6: Add `preferred_shelter` to the Drizzle schema**

In `packages/db/src/schema/listings.ts`, add to the `globalAccounts` column list:

```ts
    preferredShelter: text("preferred_shelter"),
```

- [ ] **Step 7: Apply locally and run the RLS suite**

Run: `pnpm test:rls`
Expected: PASS. This is the check that matters — the static policy text above can look correct while granting nothing, and only a runtime evaluation distinguishes the two.

- [ ] **Step 8: Commit**

```bash
git add supabase/migrations packages/db/src/schema/listings.ts packages/db/src/schema/packing-template-migration.test.ts
git commit -m "feat(db): migrate packing template, hides, status, and preferred_shelter"
```

---

## Task 3: The content generator and source data

**Files:**
- Create: `packages/db/src/seed/packing-template/source.ts`
- Create: `packages/db/src/seed/packing-template/generator.ts`
- Test: `packages/db/src/seed/packing-template/generator.test.ts`

**Interfaces:**
- Consumes: `SHELTER_TYPES`, `ShelterType` from Task 1.
- Produces: `PACKING_TEMPLATE_SOURCE: TemplateSourceCategory[]`, `generateTemplateRows(): TemplateRow[]`, `slugify(category, name): string`.

**Content rule:** every item is drawn from `docs/research/2026-08-08-packing/`. Where those reports say a spec could not be found — notably Shiftpod 1 and 2 anchor/port/cooling specs — the item states the gap and instructs the reader to verify the physical unit. Do not invent a number to fill a cell.

- [ ] **Step 1: Write the failing test**

```ts
// packages/db/src/seed/packing-template/generator.test.ts
import { describe, expect, it } from "vitest";

import { SHELTER_TYPES } from "../../schema/packing-template";
import { generateTemplateRows, slugify } from "./generator";

const rows = generateTemplateRows();

describe("slugify", () => {
  it("produces a stable two-segment ascii slug", () => {
    expect(slugify("Shelter & Setup", "Rebar caps or tennis balls")).toBe("shelter-setup/rebar-caps-or-tennis-balls");
  });

  it("collapses punctuation rather than emitting it", () => {
    expect(slugify("Water", "1.5 gal/person/day")).toBe("water/1-5-gal-person-day");
  });
});

describe("generateTemplateRows", () => {
  it("emits unique slugs", () => {
    // A duplicate slug silently collapses two items into one at insert time
    // (the unique constraint rejects it) or, worse, makes hides ambiguous.
    const slugs = rows.map((r) => r.slug);
    expect(new Set(slugs).size).toBe(slugs.length);
  });

  it("only uses shelter values the shelters table allows", () => {
    const allowed = new Set<string>(SHELTER_TYPES);
    for (const row of rows) {
      for (const shelter of row.shelters) expect(allowed.has(shelter)).toBe(true);
    }
  });

  it("cites every item that asserts a quantity or a spec", () => {
    // The rebuild's whole justification is that the previous list stated
    // uncited, sometimes contested, advice as fact.
    const numeric = rows.filter((r) => r.qty !== null || /\d/.test(r.notes ?? ""));
    const uncited = numeric.filter((r) => !r.source).map((r) => r.slug);
    expect(uncited).toEqual([]);
  });

  it("covers every official 'You Must Bring' obligation", () => {
    // Spot-check the load-bearing official items by slug so a regeneration that
    // drops one fails loudly.
    const slugs = new Set(rows.map((r) => r.slug));
    for (const required of [
      "water/water-1-5-gallons-per-person-per-day",
      "dust-weather/goggles",
      "dust-weather/particle-dust-mask",
      "health-safety/first-aid-kit",
      "shelter-setup/rebar-caps-or-tennis-balls",
    ]) {
      expect(slugs.has(required), `missing ${required}`).toBe(true);
    }
  });

  it("gives every shelter type at least one shelter-specific item", () => {
    for (const shelter of SHELTER_TYPES) {
      if (shelter === "other") continue; // "other" is a catch-all with no specific gear
      const hit = rows.some((r) => r.shelters.includes(shelter));
      expect(hit, `no items tagged for ${shelter}`).toBe(true);
    }
  });

  it("records both sides of contested advice instead of picking one", () => {
    const tarp = rows.find((r) => r.slug === "shelter-setup/under-tent-footprint");
    expect(tarp?.contested).toBeTruthy();
    expect(tarp?.contested).toMatch(/Surviving Burning Man/i);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm vitest run packages/db/src/seed/packing-template/generator.test.ts --pool=forks`
Expected: FAIL — cannot resolve `./generator`.

- [ ] **Step 3: Write the source data**

```ts
// packages/db/src/seed/packing-template/source.ts
import type { ShelterType } from "../../schema/packing-template";

export interface TemplateSourceItem {
  name: string;
  notes?: string;
  /** Omit for universal items. Most items are universal. */
  shelters?: ShelterType[];
  qty?: number;
  unit?: string;
  /** Required whenever the item asserts a number or a disputable claim. */
  source?: string;
  /** States a disagreement rather than resolving it. */
  contested?: string;
}

export interface TemplateSourceCategory {
  name: string;
  items: TemplateSourceItem[];
}

const SURVIVAL_GUIDE = "https://survival.burningman.org/survival-health-and-safety/survival/";
const BMSG_PDF = "https://survival.burningman.org/wp-content/uploads/2026/06/BMSG-2026-fin.pdf";
const SECURING = "https://burningman.org/black-rock-city/preparation/camping-tips/securing-your-structure/";
const GRAYWATER = "https://burningman.org/black-rock-city/preparation/camping-tips/gray-water/";
const RV_GUIDELINES = "https://burningman.org/black-rock-city/preparation/camping-tips/rvs";
const GENERATORS = "https://burningman.org/black-rock-city/preparation/camping-tips/generators/";
// Not the shiftpod.com marketing homepage: spar-repair procedure and the "only SP3 is well
// documented" gap both trace to the community-maintained manual, per shelter-gear.md ref [34].
const SHIFTPOD_UNOFFICIAL_MANUAL = "https://pod-community.github.io/shiftpod-unofficial-manual/all.pdf";
// The 1,300 CFM / 85 W figure is Hessaire's own spec sheet, not shiftpod.com — shelter-gear.md ref [29].
const HESSAIRE_1300_CFM = "https://hessaire.com/mobile-cooling/1300-cfm-mobile-cooler";

/**
 * The curated base list. Every entry traces to `docs/research/2026-08-08-packing/`.
 *
 * Where the research found no dependable source — Shiftpod 1 and 2 anchor, port, and
 * cooling specs are the documented example — the item says so and tells the reader to
 * verify the physical unit. An item asserting a number we cannot cite is worse than no item.
 */
export const PACKING_TEMPLATE_SOURCE: TemplateSourceCategory[] = [
  {
    name: "Water",
    items: [
      {
        name: "Water, 1.5 gallons per person per day",
        notes: "Official minimum, covering drinking, cooking, and washing. Bring more if you plan to shower.",
        // The quantity is per person per day, so it is expressed in the name and unit rather
        // than `qty`, which is a flat count. Do not put 1.5 in `qty` — it is an integer column.
        unit: "gallons/person/day",
        source: SURVIVAL_GUIDE,
      },
      { name: "Reusable water bottle", notes: "Carry it full whenever you leave camp.", source: SURVIVAL_GUIDE },
    ],
  },
  {
    name: "Dust & Weather",
    items: [
      { name: "Goggles", notes: "Sealed, for whiteouts. Bring a clear pair for night.", source: SURVIVAL_GUIDE },
      { name: "Particle dust mask", source: SURVIVAL_GUIDE },
      { name: "Rain gear", notes: "The 2023 rain event stranded the city; wet playa is impassable.", source: BMSG_PDF },
      { name: "Closed-toe footwear", source: SURVIVAL_GUIDE },
    ],
  },
  {
    name: "Health & Safety",
    items: [
      { name: "First aid kit", notes: "Extensive — there is no resupply.", source: SURVIVAL_GUIDE },
      {
        name: "Hand sanitizer, 60%+ alcohol",
        notes: "The official minimum alcohol content.",
        source: SURVIVAL_GUIDE,
      },
      { name: "Prescriptions in original containers", source: SURVIVAL_GUIDE },
      { name: "Sunscreen and sunglasses", source: SURVIVAL_GUIDE },
      {
        name: "Vinegar and water solution for playa foot",
        notes: "Playa dust is alkaline and cracks skin; a dilute vinegar rinse neutralizes it.",
        source: BMSG_PDF,
      },
    ],
  },
  {
    name: "Shelter & Setup",
    items: [
      {
        name: "Rebar caps or tennis balls",
        notes: "Uncapped rebar is an impalement hazard; exposed ends must be capped or marked.",
        shelters: ["tent", "hexayurt", "shiftpod"],
        source: SURVIVAL_GUIDE,
      },
      {
        name: "12-inch tent stakes",
        notes: "The official minimum length. Shorter stakes pull out of playa in wind.",
        shelters: ["tent", "hexayurt", "shiftpod"],
        source: SURVIVAL_GUIDE,
      },
      {
        name: "Under-tent footprint",
        notes: "If used, keep it inside the tent outline — an oversized edge collects water.",
        shelters: ["tent"],
        source: SECURING,
        contested:
          "Sources disagree. Surviving Burning Man argues against a tarp — one more item to carry, and a loose " +
          "edge traps water and dust. Community gear advice favors a fitted footprint to protect the floor from " +
          "abrasion and moisture. A footprint kept inside the perimeter is the compromise both sides accept. " +
          "This is not a universal Burning Man rule.",
      },
      { name: "Ratchet straps or tie-down rope", shelters: ["tent", "hexayurt", "shiftpod"], source: SECURING },
      {
        name: "Shiftpod spar repair kit and spare tie lines",
        notes: "The SP3 manual documents spar repair; carry gloves and dust protection for fiberglass.",
        shelters: ["shiftpod"],
        source: SHIFTPOD_UNOFFICIAL_MANUAL,
      },
      {
        name: "Verify your Shiftpod's A/C port before buying ducting",
        notes:
          "Only the SP3 is well documented. No dependable anchor, port, or cooling spec was found for the SP1 or " +
          "SP2, so measure your own unit rather than trusting a model name. Do not force a hose through fabric " +
          "without reinforcing the opening.",
        shelters: ["shiftpod"],
        source: SHIFTPOD_UNOFFICIAL_MANUAL,
      },
      {
        name: "Evaporative (swamp) cooler",
        notes:
          "Roughly 1,300 CFM at about 85 W is the commonly paired size. Put the intake outside and leave a relief " +
          "opening — a sealed shelter accumulates the humidity it adds.",
        shelters: ["shiftpod", "tent", "hexayurt"],
        source: HESSAIRE_1300_CFM,
      },
      {
        name: "Hexayurt tape and spare panels",
        shelters: ["hexayurt"],
        source: SECURING,
      },
      {
        name: "Grey water tank capacity plan",
        notes: "Dumping grey water on playa is prohibited; know your tank size and the pumping service schedule.",
        shelters: ["rv", "trailer"],
        source: RV_GUIDELINES,
      },
      {
        name: "Generator and fuel",
        notes: "Sized for your cooling load. Observe the camp's quiet hours and exhaust direction.",
        shelters: ["rv", "trailer", "van"],
        source: GENERATORS,
      },
      {
        name: "Window shade and reflective covers",
        notes: "A parked vehicle becomes an oven; interior temperature is the main failure mode here.",
        shelters: ["car", "truck", "van"],
        source: SECURING,
      },
      {
        name: "Portable shower with grey water collection",
        notes: "Non-RV washing still has to collect and pack out its water.",
        shelters: ["tent", "hexayurt", "shiftpod", "car", "truck", "van"],
        source: GRAYWATER,
      },
      { name: "Shade structure", notes: "Reflective insulation is not a substitute for shade.", source: SURVIVAL_GUIDE },
    ],
  },
  {
    name: "Lighting & Visibility",
    items: [
      {
        name: "Personal lights (EL wire or LED)",
        notes: "Unlit people at night are a documented collision hazard.",
        source: SURVIVAL_GUIDE,
      },
      { name: "Bike lights, front and rear", source: SURVIVAL_GUIDE },
      { name: "Headlamp with spare batteries", source: SURVIVAL_GUIDE },
    ],
  },
  {
    name: "Camp & Cleanup",
    items: [
      {
        name: "Five-gallon bucket with lid and liners",
        notes: "Emergency toilet and general utility.",
        qty: 1,
        source: SURVIVAL_GUIDE,
      },
      { name: "Garbage and recycling bags", source: SURVIVAL_GUIDE },
      { name: "Portable ashtray", source: SURVIVAL_GUIDE },
      { name: "Duct tape", source: SURVIVAL_GUIDE },
      {
        name: "ABC fire extinguisher",
        notes: "One central and visible per camp, plus one in each camper or trailer.",
        source: SURVIVAL_GUIDE,
      },
      { name: "Camp marker (flag or banner)", source: SURVIVAL_GUIDE },
    ],
  },
  {
    name: "Bike",
    items: [
      { name: "Working bicycle", notes: "Cruiser or mountain bike; playa dust destroys fine drivetrains.", source: SURVIVAL_GUIDE },
      { name: "Bike lock with identifying tag", source: SURVIVAL_GUIDE },
      { name: "Tube patch kit, pump, and spare tubes", source: SURVIVAL_GUIDE },
    ],
  },
  {
    name: "Admin",
    items: [
      { name: "Ticket and photo ID", source: SURVIVAL_GUIDE },
      { name: "Spare car keys", source: SURVIVAL_GUIDE },
      { name: "Battery or solar AM/FM radio", notes: "For BMIR emergency broadcasts.", source: SURVIVAL_GUIDE },
    ],
  },
];
```

**Note for the implementer:** the list above is the verified spine, not the finished set. Before moving on, extend each category from `docs/research/2026-08-08-packing/` until the tests in Step 1 pass and every shelter type has meaningful coverage. Every added item obeys the same rule — cite anything numeric or disputable, and state gaps rather than filling them.

- [ ] **Step 4: Write the generator**

```ts
// packages/db/src/seed/packing-template/generator.ts
import type { ShelterType } from "../../schema/packing-template";
import { PACKING_TEMPLATE_SOURCE } from "./source";

export interface TemplateRow {
  slug: string;
  category: string;
  name: string;
  notes: string | null;
  shelters: ShelterType[];
  qty: number | null;
  unit: string | null;
  source: string | null;
  contested: string | null;
  sortOrder: number;
}

/**
 * Stable natural key from category + name.
 *
 * Deliberately lossy and deterministic: punctuation collapses to hyphens so that
 * "1.5 gal/person/day" and "1-5 gal person day" cannot produce two different slugs
 * for the same item after an editorial tweak.
 */
export function slugify(category: string, name: string): string {
  const seg = (value: string) =>
    value
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "");
  return `${seg(category)}/${seg(name)}`;
}

export function generateTemplateRows(): TemplateRow[] {
  const rows: TemplateRow[] = [];
  let order = 0;
  for (const category of PACKING_TEMPLATE_SOURCE) {
    for (const item of category.items) {
      rows.push({
        slug: slugify(category.name, item.name),
        category: category.name,
        name: item.name,
        notes: item.notes ?? null,
        shelters: item.shelters ?? [],
        qty: item.qty ?? null,
        unit: item.unit ?? null,
        source: item.source ?? null,
        contested: item.contested ?? null,
        sortOrder: order++,
      });
    }
  }
  return rows;
}
```

- [ ] **Step 5: Run test to verify it passes**

Run: `pnpm vitest run packages/db/src/seed/packing-template/generator.test.ts --pool=forks`
Expected: PASS, 8 tests. If "gives every shelter type at least one shelter-specific item" fails, add the missing items from the research — do not weaken the test.

- [ ] **Step 6: Commit**

```bash
git add packages/db/src/seed/packing-template/
git commit -m "feat(db): generate the researched packing template from cited sources"
```

---

## Task 4: Seed loader

**Files:**
- Create: `packages/db/src/seed/packing-template/index.ts`
- Modify: `packages/db/src/index.ts`
- Test: `packages/db/src/seed/packing-template/seed.test.ts`

**Interfaces:**
- Consumes: `generateTemplateRows()` from Task 3, `packingTemplateItems` from Task 1.
- Produces: `seedPackingTemplate(tx?: Tx): Promise<void>`.

- [ ] **Step 1: Write the failing test**

```ts
// packages/db/src/seed/packing-template/seed.test.ts
import { beforeEach, describe, expect, it, vi } from "vitest";

const { onConflictDoUpdate, values, insert } = vi.hoisted(() => {
  const onConflictDoUpdate = vi.fn().mockResolvedValue(undefined);
  const values = vi.fn(() => ({ onConflictDoUpdate }));
  const insert = vi.fn(() => ({ values }));
  return { onConflictDoUpdate, values, insert };
});

vi.mock("../../client", () => ({ dbAdmin: { insert } }));

import { seedPackingTemplate } from "./index";

describe("seedPackingTemplate", () => {
  beforeEach(() => vi.clearAllMocks());

  it("upserts on slug rather than inserting duplicates", async () => {
    // Re-running the seeder after a content edit must update in place. A plain
    // insert would violate the slug unique constraint and abort the whole seed.
    await seedPackingTemplate();
    expect(insert).toHaveBeenCalledOnce();
    expect(onConflictDoUpdate).toHaveBeenCalledOnce();
    const arg = onConflictDoUpdate.mock.calls[0]?.[0] as { set: Record<string, unknown> };
    expect(Object.keys(arg.set)).toEqual(
      expect.arrayContaining(["category", "name", "notes", "shelters", "qty", "unit", "source", "contested"]),
    );
  });

  it("passes every generated row in one statement", async () => {
    await seedPackingTemplate();
    const rows = values.mock.calls[0]?.[0] as unknown[];
    expect(rows.length).toBeGreaterThan(20);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm vitest run packages/db/src/seed/packing-template/seed.test.ts --pool=forks`
Expected: FAIL — cannot resolve `./index`.

- [ ] **Step 3: Write the seeder**

```ts
// packages/db/src/seed/packing-template/index.ts
import { dbAdmin } from "../../client";
import type { Tx } from "../../plan-limits";
import { packingTemplateItems } from "../../schema/packing-template";
import { generateTemplateRows } from "./generator";

export { generateTemplateRows, slugify } from "./generator";
export { PACKING_TEMPLATE_SOURCE } from "./source";
export type { TemplateRow } from "./generator";

/**
 * Upserts the curated base by slug.
 *
 * Upsert rather than insert because this runs on every deploy that changes the
 * content: the slug is stable, so an edited note must update the existing row
 * rather than collide with it. Rows removed from the source are intentionally
 * left in place — deleting one would strand any hide or status keyed to its slug,
 * and retiring an item is a deliberate act, not a side effect of an edit.
 */
export async function seedPackingTemplate(tx?: Tx): Promise<void> {
  const client = tx ?? dbAdmin;
  const rows = generateTemplateRows();
  if (rows.length === 0) return;
  await client
    .insert(packingTemplateItems)
    .values(rows)
    .onConflictDoUpdate({
      target: packingTemplateItems.slug,
      set: {
        category: sql`excluded.category`,
        name: sql`excluded.name`,
        notes: sql`excluded.notes`,
        shelters: sql`excluded.shelters`,
        qty: sql`excluded.qty`,
        unit: sql`excluded.unit`,
        source: sql`excluded.source`,
        contested: sql`excluded.contested`,
        sortOrder: sql`excluded.sort_order`,
      },
    });
}
```

Add `import { sql } from "drizzle-orm";` at the top.

- [ ] **Step 4: Export from the package barrel**

In `packages/db/src/index.ts`, alongside the existing seed exports:

```ts
export { seedPackingTemplate } from "./seed/packing-template";
```

- [ ] **Step 5: Run test to verify it passes**

Run: `pnpm vitest run packages/db/src/seed/packing-template/seed.test.ts --pool=forks`
Expected: PASS, 2 tests.

- [ ] **Step 6: Commit**

```bash
git add packages/db/src/seed/packing-template/ packages/db/src/index.ts
git commit -m "feat(db): seed the packing template by slug upsert"
```

---

## Task 5: The pure resolver

**Files:**
- Create: `packages/db/src/queries/packing-resolver.ts`
- Modify: `packages/db/src/queries/index.ts`
- Test: `packages/db/src/queries/packing-resolver.test.ts`

**Interfaces:**
- Consumes: `ShelterType` from Task 1.
- Produces:
  - `interface ResolvedItem { slug; category; name; notes; shelters; qty; unit; source; contested; layer: "global" | "camp" | "personal"; status: string | null }`
  - `resolvePackingList(input: ResolverInput): ResolvedItem[]`
  - `interface ResolverInput { base; campAdds; personalAdds; hiddenByOrg; hiddenByUser; statusBySlug; shelter }`

**Barrel export:** `packages/db/src/queries/index.ts` is a flat `export * from "./<file>"` list, and `packages/db/src/index.ts` does `export * from "./queries"`. A new query file that is not added here is unreachable from `@playa-os/db` — Task 8 and Task 9 import from that package root, so this is not optional cleanup.

This task has no DB access at all. That is the point: the merge rules are where the bugs live, and a pure function is the only version of them that can be exhaustively tested.

- [ ] **Step 1: Write the failing test**

```ts
// packages/db/src/queries/packing-resolver.test.ts
import { describe, expect, it } from "vitest";

import { type ResolverInput, resolvePackingList } from "./packing-resolver";

function baseItem(over: Partial<ResolverInput["base"][number]> = {}) {
  return {
    slug: "shelter-setup/rebar-caps",
    category: "Shelter & Setup",
    name: "Rebar caps",
    notes: "Cap exposed rebar.",
    shelters: [] as string[],
    qty: null,
    unit: null,
    source: null,
    contested: null,
    sortOrder: 0,
    ...over,
  };
}

function input(over: Partial<ResolverInput> = {}): ResolverInput {
  return {
    base: [baseItem()],
    campAdds: [],
    personalAdds: [],
    hiddenByOrg: new Set<string>(),
    hiddenByUser: new Set<string>(),
    statusBySlug: new Map<string, string>(),
    shelter: null,
    ...over,
  };
}

describe("resolvePackingList", () => {
  it("returns base items when nothing overrides them", () => {
    const out = resolvePackingList(input());
    expect(out.map((i) => i.slug)).toEqual(["shelter-setup/rebar-caps"]);
    expect(out[0].layer).toBe("global");
  });

  it("drops an item the org hid", () => {
    const out = resolvePackingList(input({ hiddenByOrg: new Set(["shelter-setup/rebar-caps"]) }));
    expect(out).toEqual([]);
  });

  it("drops an item the user hid", () => {
    const out = resolvePackingList(input({ hiddenByUser: new Set(["shelter-setup/rebar-caps"]) }));
    expect(out).toEqual([]);
  });

  it("prefers a personal note over a camp note over the base note", () => {
    const out = resolvePackingList(
      input({
        campAdds: [{ ...baseItem({ notes: "Camp supplies rebar." }), overridesSlug: "shelter-setup/rebar-caps" }],
        personalAdds: [{ ...baseItem({ notes: "Mine are in the red bin." }), overridesSlug: "shelter-setup/rebar-caps" }],
      }),
    );
    expect(out).toHaveLength(1);
    expect(out[0].notes).toBe("Mine are in the red bin.");
  });

  it("falls back to the camp note when the person set none", () => {
    const out = resolvePackingList(
      input({ campAdds: [{ ...baseItem({ notes: "Camp supplies rebar." }), overridesSlug: "shelter-setup/rebar-caps" }] }),
    );
    expect(out[0].notes).toBe("Camp supplies rebar.");
  });

  it("never lets an override change the base item's name", () => {
    // The name is what the slug encodes. Letting it drift breaks the join that
    // status and hides depend on.
    const out = resolvePackingList(
      input({
        campAdds: [{ ...baseItem({ name: "Something else" }), overridesSlug: "shelter-setup/rebar-caps" }],
      }),
    );
    expect(out[0].name).toBe("Rebar caps");
  });

  it("includes camp and personal adds that override nothing", () => {
    const out = resolvePackingList(
      input({
        campAdds: [{ ...baseItem({ slug: "camp:1", name: "Shade shift" }), overridesSlug: null }],
        personalAdds: [{ ...baseItem({ slug: "me:1", name: "Duct collar" }), overridesSlug: null }],
      }),
    );
    expect(out.map((i) => i.name).sort()).toEqual(["Duct collar", "Rebar caps", "Shade shift"]);
    expect(out.find((i) => i.slug === "camp:1")?.layer).toBe("camp");
    expect(out.find((i) => i.slug === "me:1")?.layer).toBe("personal");
  });

  it("keeps an untagged item under any shelter filter", () => {
    const out = resolvePackingList(input({ shelter: "shiftpod" }));
    expect(out).toHaveLength(1);
  });

  it("keeps an item tagged for the caller's shelter", () => {
    const out = resolvePackingList(input({ base: [baseItem({ shelters: ["shiftpod", "tent"] })], shelter: "shiftpod" }));
    expect(out).toHaveLength(1);
  });

  it("excludes an item tagged only for other shelters", () => {
    const out = resolvePackingList(input({ base: [baseItem({ shelters: ["rv"] })], shelter: "shiftpod" }));
    expect(out).toEqual([]);
  });

  it("applies no shelter filter when the caller's shelter is unknown", () => {
    // Unknown must mean "show everything", not "show only universal items" —
    // silently hiding shelter gear from someone we could not classify is the
    // worse failure.
    const out = resolvePackingList(input({ base: [baseItem({ shelters: ["rv"] })], shelter: null }));
    expect(out).toHaveLength(1);
  });

  it("attaches status by slug", () => {
    const out = resolvePackingList(input({ statusBySlug: new Map([["shelter-setup/rebar-caps", "packed"]]) }));
    expect(out[0].status).toBe("packed");
  });

  it("reports null status for an item the user has not touched", () => {
    expect(resolvePackingList(input())[0].status).toBeNull();
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm vitest run packages/db/src/queries/packing-resolver.test.ts --pool=forks`
Expected: FAIL — cannot resolve `./packing-resolver`.

- [ ] **Step 3: Write the resolver**

```ts
// packages/db/src/queries/packing-resolver.ts

export type PackingLayer = "global" | "camp" | "personal";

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
}

/** A camp or personal row. `overridesSlug` set means it patches a base item. */
export interface LayerItem extends BaseItem {
  overridesSlug: string | null;
}

export interface ResolvedItem extends BaseItem {
  layer: PackingLayer;
  status: string | null;
}

export interface ResolverInput {
  base: BaseItem[];
  campAdds: LayerItem[];
  personalAdds: LayerItem[];
  hiddenByOrg: Set<string>;
  hiddenByUser: Set<string>;
  statusBySlug: Map<string, string>;
  /** Null means unknown — apply no shelter filter. */
  shelter: string | null;
}

/** An item is shown when it is universal, or when it names the caller's shelter. */
function matchesShelter(shelters: string[], shelter: string | null): boolean {
  if (shelter === null) return true;
  if (shelters.length === 0) return true;
  return shelters.includes(shelter);
}

/** Patch a base item with an override, ignoring any attempt to change `name`. */
function applyOverride(item: BaseItem, override: LayerItem | undefined): BaseItem {
  if (!override) return item;
  return {
    ...item,
    notes: override.notes ?? item.notes,
    qty: override.qty ?? item.qty,
    unit: override.unit ?? item.unit,
  };
}

/**
 * Merge the three layers.
 *
 *   resolved = (global - hidden) + camp adds + personal adds
 *
 * with notes/qty/unit taken from the highest layer that specifies them, and the
 * shelter filter applied last so that an override cannot smuggle in an item the
 * filter should have removed.
 */
export function resolvePackingList(input: ResolverInput): ResolvedItem[] {
  const campOverrides = new Map<string, LayerItem>();
  const personalOverrides = new Map<string, LayerItem>();
  for (const item of input.campAdds) if (item.overridesSlug) campOverrides.set(item.overridesSlug, item);
  for (const item of input.personalAdds) if (item.overridesSlug) personalOverrides.set(item.overridesSlug, item);

  const out: ResolvedItem[] = [];

  for (const item of input.base) {
    if (input.hiddenByOrg.has(item.slug) || input.hiddenByUser.has(item.slug)) continue;
    const withCamp = applyOverride(item, campOverrides.get(item.slug));
    const resolved = applyOverride(withCamp, personalOverrides.get(item.slug));
    out.push({ ...resolved, layer: "global", status: input.statusBySlug.get(item.slug) ?? null });
  }

  for (const [items, layer] of [
    [input.campAdds, "camp"],
    [input.personalAdds, "personal"],
  ] as const) {
    for (const item of items) {
      if (item.overridesSlug) continue; // already folded into its base item above
      if (input.hiddenByUser.has(item.slug)) continue;
      out.push({ ...item, layer, status: input.statusBySlug.get(item.slug) ?? null });
    }
  }

  return out.filter((item) => matchesShelter(item.shelters, input.shelter)).sort((a, b) => a.sortOrder - b.sortOrder);
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm vitest run packages/db/src/queries/packing-resolver.test.ts --pool=forks`
Expected: PASS, 13 tests.

- [ ] **Step 5: Mutation-check each merge rule**

This repo has shipped tests that assert nothing — one landed in PR #1760. A pure merge function is exactly where that happens, so verify each rule's test actually fails when the rule is removed. For each mutation below, apply it, run the suite, confirm **only** the named test fails, then revert.

| Mutation | Test that must fail |
|---|---|
| `matchesShelter` returns `true` unconditionally | "excludes an item tagged only for other shelters" |
| `matchesShelter` returns `shelters.includes(shelter)` without the `shelter === null` guard | "applies no shelter filter when the caller's shelter is unknown" |
| Drop `hiddenByOrg.has(...)` from the skip condition | "drops an item the org hid" |
| `applyOverride` also copies `name` | "never lets an override change the base item's name" |
| Swap the `withCamp` / `resolved` order so camp wins | "prefers a personal note over a camp note over the base note" |
| `statusBySlug.get(...)` replaced with `null` | "attaches status by slug" |

Record the result in the commit body. If any mutation leaves the suite green, that test is vacuous — fix the test before continuing.

- [ ] **Step 6: Add the barrel export**

In `packages/db/src/queries/index.ts`, add alongside the existing entries:

```ts
export * from "./packing-resolver";
```

- [ ] **Step 7: Commit**

```bash
git add packages/db/src/queries/packing-resolver.ts packages/db/src/queries/packing-resolver.test.ts packages/db/src/queries/index.ts
git commit -m "feat(db): add the pure three-layer packing resolver

Mutation-checked: each of the six merge rules was disabled in turn and the
corresponding test failed, and only that test."
```

---

## Task 6: Shelter inference

**Files:**
- Create: `packages/db/src/queries/shelter-preference.ts`
- Modify: `packages/db/src/queries/index.ts`
- Test: `packages/db/src/queries/shelter-preference.test.ts`

**Interfaces:**
- Consumes: `shelters`, `shelterAssignments`, `globalAccounts`, `profiles` tables.
- Produces: `resolveShelterType(opts: { explicit?: string | null; supabaseUserId?: string | null; orgId?: string | null; year: number }): Promise<string | null>`.

**Why `orgId` is in the signature:** `profiles_supabase_user_id_org_id_key` is unique on `(supabase_user_id, org_id)` — one Supabase user can hold a profile, and therefore a shelter assignment, in more than one org. Without `orgId`, a caller asking "what's my shelter in org A" could have the answer determined by an unrelated assignment in org B. `orgId` is optional because the personal-account MCP tool (Task 8) has no single org to pass; when it's omitted, the query is unscoped across all of the caller's orgs, same as before.

**Barrel export:** same requirement as Task 5 — add this file to `packages/db/src/queries/index.ts` or it is unreachable from `@playa-os/db`.

- [ ] **Step 1: Write the failing test**

The assignment lookup needs two joins, not one: `shelterAssignments` has no `supabaseUserId` column, so reaching `profiles.supabaseUserId` requires joining `profiles` in as well as `shelters`. The mock chain reflects that — `.from().innerJoin().innerJoin().where()` for the assignment path, `.from().where().limit()` for the account-fallback path.

```ts
// packages/db/src/queries/shelter-preference.test.ts
import { beforeEach, describe, expect, it, vi } from "vitest";

const { assignmentRows, accountRows, capturedWhere } = vi.hoisted(() => ({
  assignmentRows: { value: [] as Array<{ shelterType: string }> },
  accountRows: { value: [] as Array<{ preferredShelter: string | null }> },
  // Captured rather than asserted-on directly: a Drizzle condition object's exact shape is an
  // implementation detail. Comparing two captures for inequality proves the query changes shape
  // when orgId is supplied, without coupling the test to Drizzle's internal AST.
  capturedWhere: { value: undefined as unknown },
}));

vi.mock("../client", () => ({
  dbAdmin: {
    select: vi.fn(() => ({
      from: vi.fn(() => ({
        innerJoin: vi.fn(() => ({
          innerJoin: vi.fn(() => ({
            where: vi.fn((cond: unknown) => {
              capturedWhere.value = cond;
              return assignmentRows.value;
            }),
          })),
        })),
        where: vi.fn(() => ({ limit: vi.fn(async () => accountRows.value) })),
      })),
    })),
  },
}));

import { resolveShelterType } from "./shelter-preference";

describe("resolveShelterType", () => {
  beforeEach(() => {
    assignmentRows.value = [];
    accountRows.value = [];
    capturedWhere.value = undefined;
  });

  it("prefers an explicit argument over everything else", async () => {
    assignmentRows.value = [{ shelterType: "rv" }];
    expect(await resolveShelterType({ explicit: "tent", supabaseUserId: "u1", year: 2026 })).toBe("tent");
  });

  it("infers from a single shelter assignment", async () => {
    assignmentRows.value = [{ shelterType: "shiftpod" }];
    expect(await resolveShelterType({ supabaseUserId: "u1", year: 2026 })).toBe("shiftpod");
  });

  it("declines to guess when the user has assignments in two camps", async () => {
    // A wrong inferred shelter silently hides gear the caller needs, and they
    // cannot tell filtering happened. No filter is the safer failure.
    assignmentRows.value = [{ shelterType: "shiftpod" }, { shelterType: "rv" }];
    accountRows.value = [{ preferredShelter: null }];
    expect(await resolveShelterType({ supabaseUserId: "u1", year: 2026 })).toBeNull();
  });

  it("scopes the assignment lookup to the given org", async () => {
    // Without an org filter, a caller with assignments in two orgs would have the answer
    // for org A determined by an assignment in org B — the exact leak this test guards.
    assignmentRows.value = [{ shelterType: "hexayurt" }];
    await resolveShelterType({ supabaseUserId: "u1", orgId: "org-1", year: 2026 });
    const withOrg = capturedWhere.value;

    await resolveShelterType({ supabaseUserId: "u1", year: 2026 });
    const withoutOrg = capturedWhere.value;

    expect(withOrg).not.toEqual(withoutOrg);
  });

  it("falls back to the account preference when there is no assignment", async () => {
    accountRows.value = [{ preferredShelter: "hexayurt" }];
    expect(await resolveShelterType({ supabaseUserId: "u1", year: 2026 })).toBe("hexayurt");
  });

  it("returns null for an anonymous caller", async () => {
    expect(await resolveShelterType({ year: 2026 })).toBeNull();
  });

  it("rejects an explicit value outside the allowed set", async () => {
    expect(await resolveShelterType({ explicit: "yurt-ish", year: 2026 })).toBeNull();
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm vitest run packages/db/src/queries/shelter-preference.test.ts --pool=forks`
Expected: FAIL — cannot resolve `./shelter-preference`.

- [ ] **Step 3: Write the resolver**

```ts
// packages/db/src/queries/shelter-preference.ts
import { and, eq } from "drizzle-orm";

import { dbAdmin } from "../client";
import { globalAccounts } from "../schema/listings";
import { profiles } from "../schema/profiles";
import { SHELTER_TYPES } from "../schema/packing-template";
import { shelterAssignments, shelters } from "../schema/shelters";

function isShelterType(value: string | null | undefined): value is string {
  return typeof value === "string" && (SHELTER_TYPES as readonly string[]).includes(value);
}

/**
 * Resolve the caller's shelter, in order: explicit argument, their shelter
 * assignment for the year, their account preference, otherwise unknown.
 *
 * A caller with assignments in more than one camp resolves to null rather than
 * picking one. Filtering on a guessed shelter removes items the caller needs and
 * gives them no signal that it happened; showing everything is the safer failure.
 *
 * `orgId` is optional — `profiles_supabase_user_id_org_id_key` is unique on
 * `(supabase_user_id, org_id)`, so one Supabase user can hold a profile, and therefore
 * a shelter assignment, in more than one org. Without it, a caller with camps in two
 * orgs could have the answer for org A determined by an assignment in org B. It is
 * optional because the personal-account MCP tool has no single org to pass; omitting
 * it falls back to the unscoped-across-all-orgs behavior.
 */
export async function resolveShelterType(opts: {
  explicit?: string | null;
  supabaseUserId?: string | null;
  orgId?: string | null;
  year: number;
}): Promise<string | null> {
  if (opts.explicit) return isShelterType(opts.explicit) ? opts.explicit : null;
  if (!opts.supabaseUserId) return null;

  const assigned = await dbAdmin
    .select({ shelterType: shelters.shelterType })
    .from(shelterAssignments)
    .innerJoin(
      profiles,
      and(eq(shelterAssignments.userId, profiles.id), eq(shelterAssignments.orgId, profiles.orgId)),
    )
    .innerJoin(
      shelters,
      and(eq(shelterAssignments.shelterId, shelters.id), eq(shelterAssignments.orgId, shelters.orgId)),
    )
    .where(
      and(
        eq(profiles.supabaseUserId, opts.supabaseUserId),
        eq(shelters.year, opts.year),
        opts.orgId ? eq(shelterAssignments.orgId, opts.orgId) : undefined,
      ),
    );

  const distinct = [...new Set(assigned.map((row) => row.shelterType))];
  if (distinct.length === 1 && isShelterType(distinct[0])) return distinct[0];

  const [account] = await dbAdmin
    .select({ preferredShelter: globalAccounts.preferredShelter })
    .from(globalAccounts)
    .where(eq(globalAccounts.id, opts.supabaseUserId))
    .limit(1);

  return isShelterType(account?.preferredShelter) ? account.preferredShelter : null;
}
```

`and(...)` ignores `undefined` arguments (Drizzle's own behavior), so the `opts.orgId ? eq(...) : undefined` form adds the condition only when an org was supplied, rather than needing two separate query-building branches.

Reaching `profiles.supabaseUserId` requires joining `profiles` in — `shelterAssignments` has no `supabaseUserId` column itself, only `userId` (a FK to `profiles.id`). Verify `shelterAssignments.userId` and `profiles.id`/`profiles.orgId`/`profiles.supabaseUserId` against the real schema files (`packages/db/src/schema/shelters.ts`, `packages/db/src/schema/profiles.ts`) before writing this — the column names above are correct as of Task 1-5, but schema is a moving target across a large plan.

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm vitest run packages/db/src/queries/shelter-preference.test.ts --pool=forks`
Expected: PASS, 7 tests.

- [ ] **Step 5: Add the barrel export**

In `packages/db/src/queries/index.ts`, add alongside the existing entries:

```ts
export * from "./shelter-preference";
```

- [ ] **Step 6: Commit**

```bash
git add packages/db/src/queries/shelter-preference.ts packages/db/src/queries/shelter-preference.test.ts packages/db/src/queries/index.ts
git commit -m "feat(db): infer shelter type from assignment or account preference"
```

---

## Task 7: Composition read layer

**Files:**
- Create: `packages/db/src/queries/packing-composition.ts`
- Modify: `packages/db/src/schema/packing.ts`
- Modify: `packages/db/src/queries/index.ts`
- Test: `packages/db/src/queries/packing-composition.test.ts`

**Interfaces:**
- Consumes: `resolvePackingList` (Task 5), `resolveShelterType` (Task 6), the tables from Task 1.
- Produces: `getResolvedPackingList(opts: { supabaseUserId?: string | null; orgId?: string | null; year: number; shelter?: string | null }): Promise<ResolvedItem[]>` and `getPackingTemplate(shelter: string | null): Promise<ResolvedItem[]>`.

- [ ] **Step 1: Add `overridesSlug` to both layer tables**

In `packages/db/src/schema/packing.ts`, add to `packingListItems`:

```ts
    /** When set, this row patches the base template item with this slug rather than adding a new item. */
    overridesSlug: text("overrides_slug"),
```

and the same column to `personalItems`. Remove `status` from `personalItems` — status now lives in `packing_item_status`, and two stores would disagree.

- [ ] **Step 2: Extend the migration**

Append to the Task 2 migration file:

```sql
ALTER TABLE public.packing_list_items ADD COLUMN overrides_slug text;
ALTER TABLE public.personal_items ADD COLUMN overrides_slug text;

CREATE INDEX idx_packing_list_items_overrides ON public.packing_list_items (overrides_slug);
CREATE INDEX idx_personal_items_overrides ON public.personal_items (overrides_slug);

-- personal_items.status moves to packing_item_status. Carry the existing values across
-- under the current camp year before dropping the column, so nobody loses a checkmark.
INSERT INTO public.packing_item_status (supabase_user_id, slug, year, status)
SELECT pi.supabase_user_id, 'me:' || pi.id::text, EXTRACT(year FROM CURRENT_DATE)::integer, pi.status
FROM public.personal_items pi
ON CONFLICT (supabase_user_id, slug, year) DO NOTHING;

ALTER TABLE public.personal_items DROP COLUMN status;
```

- [ ] **Step 3: Write the failing test**

```ts
// packages/db/src/queries/packing-composition.test.ts
import { describe, expect, it, vi } from "vitest";

vi.mock("./shelter-preference", () => ({ resolveShelterType: vi.fn().mockResolvedValue("shiftpod") }));

// .from(...) needs three exits: .where() for the hides/personal/status reads, .orderBy()
// for the template read, and .innerJoin(...).where() for the camp-add read (the only one
// that joins to resolve a category name from categoryId).
vi.mock("../client", () => ({
  dbAdmin: {
    select: vi.fn(() => ({
      from: vi.fn(() => ({
        where: vi.fn(async () => []),
        orderBy: vi.fn(async () => []),
        innerJoin: vi.fn(() => ({ where: vi.fn(async () => []) })),
      })),
    })),
  },
}));

import { getResolvedPackingList } from "./packing-composition";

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
```

- [ ] **Step 4: Run test to verify it fails**

Run: `pnpm vitest run packages/db/src/queries/packing-composition.test.ts --pool=forks`
Expected: FAIL — cannot resolve `./packing-composition`.

- [ ] **Step 5: Write the composition reader**

Camp and personal rows do not carry the fields `LayerItem` needs — `packing_list_items` has `categoryId` (a FK) rather than `category`, and neither table has `slug`, `shelters`, `source`, or `contested`. Selecting raw rows and casting to `LayerItem[]` would leave those fields `undefined` and crash the resolver's `shelters.includes(...)` call. Each row is explicitly mapped instead, and an add that is not an override gets a synthetic slug — `camp:<uuid>` or `me:<uuid>` — matching the identity scheme the spec defines for adds.

```ts
// packages/db/src/queries/packing-composition.ts
import { and, eq } from "drizzle-orm";

import { dbAdmin } from "../client";
import { packingListCategories, packingListItems, personalItems } from "../schema/packing";
import {
  packingItemStatus,
  packingTemplateHidesOrg,
  packingTemplateHidesUser,
  packingTemplateItems,
} from "../schema/packing-template";
import { type BaseItem, type LayerItem, type ResolvedItem, resolvePackingList } from "./packing-resolver";
import { resolveShelterType } from "./shelter-preference";

/** The base list alone, shelter-filtered. Used by the public API and the anonymous MCP tool. */
export async function getPackingTemplate(shelter: string | null): Promise<ResolvedItem[]> {
  const base = (await dbAdmin.select().from(packingTemplateItems).orderBy(packingTemplateItems.sortOrder)) as BaseItem[];
  return resolvePackingList({
    base,
    campAdds: [],
    personalAdds: [],
    hiddenByOrg: new Set(),
    hiddenByUser: new Set(),
    statusBySlug: new Map(),
    shelter,
  });
}

/** Maps a camp_list_items row (joined to its category name) into resolver shape. */
function toCampLayerItem(row: {
  id: string;
  name: string;
  notes: string | null;
  sortOrder: number | null;
  overridesSlug: string | null;
  categoryName: string;
}): LayerItem {
  return {
    slug: row.overridesSlug ?? `camp:${row.id}`,
    category: row.categoryName,
    name: row.name,
    notes: row.notes,
    shelters: [],
    qty: null,
    unit: null,
    source: null,
    contested: null,
    sortOrder: row.sortOrder ?? 0,
    overridesSlug: row.overridesSlug,
  };
}

/** Maps a personal_items row into resolver shape. `category` is a plain text column here, no join needed. */
function toPersonalLayerItem(row: {
  id: string;
  name: string;
  category: string;
  notes: string | null;
  qty: number;
  unit: string | null;
  overridesSlug: string | null;
}): LayerItem {
  return {
    slug: row.overridesSlug ?? `me:${row.id}`,
    category: row.category,
    name: row.name,
    notes: row.notes,
    shelters: [],
    qty: row.qty,
    unit: row.unit,
    source: null,
    contested: null,
    sortOrder: 0,
    overridesSlug: row.overridesSlug,
  };
}

/**
 * The full three-layer view. Every layer is optional: an anonymous caller gets the
 * base alone, a signed-in caller with no camp gets base + personal, and a camp
 * member gets all three.
 */
export async function getResolvedPackingList(opts: {
  supabaseUserId?: string | null;
  orgId?: string | null;
  year: number;
  shelter?: string | null;
}): Promise<ResolvedItem[]> {
  const shelter = await resolveShelterType({
    explicit: opts.shelter ?? null,
    supabaseUserId: opts.supabaseUserId ?? null,
    orgId: opts.orgId ?? null,
    year: opts.year,
  });

  const base = (await dbAdmin.select().from(packingTemplateItems).orderBy(packingTemplateItems.sortOrder)) as BaseItem[];

  const campAdds: LayerItem[] = opts.orgId
    ? (
        await dbAdmin
          .select({
            id: packingListItems.id,
            name: packingListItems.name,
            notes: packingListItems.notes,
            sortOrder: packingListItems.sortOrder,
            overridesSlug: packingListItems.overridesSlug,
            categoryName: packingListCategories.name,
          })
          .from(packingListItems)
          .innerJoin(
            packingListCategories,
            and(
              eq(packingListItems.categoryId, packingListCategories.id),
              eq(packingListCategories.orgId, opts.orgId),
            ),
          )
          .where(eq(packingListItems.orgId, opts.orgId))
      ).map(toCampLayerItem)
    : [];

  const personalAdds: LayerItem[] = opts.supabaseUserId
    ? (
        await dbAdmin
          .select({
            id: personalItems.id,
            name: personalItems.name,
            category: personalItems.category,
            notes: personalItems.notes,
            qty: personalItems.qty,
            unit: personalItems.unit,
            overridesSlug: personalItems.overridesSlug,
          })
          .from(personalItems)
          .where(eq(personalItems.supabaseUserId, opts.supabaseUserId))
      ).map(toPersonalLayerItem)
    : [];

  const hiddenByOrg = new Set(
    opts.orgId
      ? (
          await dbAdmin
            .select({ slug: packingTemplateHidesOrg.slug })
            .from(packingTemplateHidesOrg)
            .where(eq(packingTemplateHidesOrg.orgId, opts.orgId))
        ).map((r) => r.slug)
      : [],
  );

  const hiddenByUser = new Set(
    opts.supabaseUserId
      ? (
          await dbAdmin
            .select({ slug: packingTemplateHidesUser.slug })
            .from(packingTemplateHidesUser)
            .where(eq(packingTemplateHidesUser.supabaseUserId, opts.supabaseUserId))
        ).map((r) => r.slug)
      : [],
  );

  const statusBySlug = new Map<string, string>();
  if (opts.supabaseUserId) {
    const statusRows = await dbAdmin
      .select({ slug: packingItemStatus.slug, status: packingItemStatus.status })
      .from(packingItemStatus)
      .where(
        and(eq(packingItemStatus.supabaseUserId, opts.supabaseUserId), eq(packingItemStatus.year, opts.year)),
      );
    for (const row of statusRows) statusBySlug.set(row.slug, row.status);
  }

  return resolvePackingList({ base, campAdds, personalAdds, hiddenByOrg, hiddenByUser, statusBySlug, shelter });
}
```

- [ ] **Step 6: Run test to verify it passes**

Run: `pnpm vitest run packages/db/src/queries/packing-composition.test.ts --pool=forks`
Expected: PASS, 2 tests.

- [ ] **Step 7: Add the barrel export**

In `packages/db/src/queries/index.ts`, add alongside the existing entries:

```ts
export * from "./packing-composition";
```

- [ ] **Step 8: Commit**

```bash
git add packages/db/src/queries/packing-composition.ts packages/db/src/queries/packing-composition.test.ts packages/db/src/queries/index.ts packages/db/src/schema/packing.ts supabase/migrations
git commit -m "feat(db): read and compose the three packing layers"
```

---

## Task 8: MCP surface

**Files:**
- Modify: `packages/mcp/src/tools/public.ts:238-249`
- Modify: `packages/mcp/src/tools/public-read.ts`
- Test: `packages/mcp/src/tools/public.test.ts`, `packages/mcp/src/tools/public-read.test.ts`

**Interfaces:**
- Consumes: `getPackingTemplate`, `getResolvedPackingList` from Task 7.
- Produces: `playaos_get_packing_template` with an optional `shelter` input; a new `playaos_my_resolved_packing_list`.

- [ ] **Step 1: Write the failing test**

Append to `packages/mcp/src/tools/public.test.ts`:

```ts
describe("playaos_get_packing_template shelter filter", () => {
  it("accepts an optional shelter argument", async () => {
    const server = makeServer();
    const r = parse(await callTool(server, "playaos_get_packing_template", { shelter: "shiftpod" }));
    expect(r).toBeTruthy();
  });

  it("rejects a shelter value outside the allowed set rather than silently ignoring it", async () => {
    // Silently ignoring a bad value returns an unfiltered list that the caller
    // believes is filtered — the failure is invisible at the call site.
    const server = makeServer();
    const r = parse(await callTool(server, "playaos_get_packing_template", { shelter: "castle" }));
    expect(JSON.stringify(r)).toMatch(/shelter/i);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm vitest run packages/mcp/src/tools/public.test.ts --pool=forks`
Expected: FAIL — the tool declares an empty input schema, so `shelter` is rejected as an unknown argument.

- [ ] **Step 3: Update the template tool**

Replace the `playaos_get_packing_template` registration in `packages/mcp/src/tools/public.ts`:

```ts
  // ─── playaos_get_packing_template ─────────────────────────────────
  server.registerTool(
    "playaos_get_packing_template",
    {
      title: "Get the Burning Man packing list",
      annotations: READS,
      description:
        "Get the curated PlayaOS Burning Man packing list, grouped by category. Pass `shelter` to narrow it to " +
        "what your shelter actually needs — an RV camper does not need rebar and a tent camper does not need a " +
        "grey water tank. Omitted means unfiltered.",
      inputSchema: {
        shelter: z.enum(SHELTER_TYPES).optional(),
      },
      _meta: packingMeta,
    },
    async (input) =>
      safeWidgetHandler(packingMeta, async () => {
        const items = await getPackingTemplate(input.shelter ?? null);
        return { categories: groupByCategory(items), shelter: input.shelter ?? null };
      }),
  );
```

Add a local helper in the same file:

```ts
/** The widget renders categories, so regroup the flat resolved list for it. */
function groupByCategory(items: ResolvedItem[]): Array<{ name: string; items: Array<{ name: string; notes: string | null }> }> {
  const byCategory = new Map<string, Array<{ name: string; notes: string | null }>>();
  for (const item of items) {
    const bucket = byCategory.get(item.category) ?? [];
    bucket.push({ name: item.name, notes: item.notes });
    byCategory.set(item.category, bucket);
  }
  return [...byCategory].map(([name, catItems]) => ({ name, items: catItems }));
}
```

Update the existing `@playa-os/db` named-import block at the top of the file: remove `DEFAULT_PACKING_LIST`, add `getPackingTemplate` and `SHELTER_TYPES` to the value imports, and add a separate type-only import:

```ts
import type { ResolvedItem } from "@playa-os/db";
```

(the existing block already imports `bmPlayaStats`, `currentBmYear`, `describeAvailability`, and others from the same package — extend that list rather than adding a second value-import statement for `@playa-os/db`.)

- [ ] **Step 4: Add the resolved-list tool**

`public-read.ts` does not yet import `z` or the two new functions. Update its top-of-file imports:

```ts
import { getResolvedPackingList, listListingsByOwner, listPersonalItems, SHELTER_TYPES } from "@playa-os/db";
import { z } from "zod";
```

Then append inside the registrar in `packages/mcp/src/tools/public-read.ts`:

```ts
  // ─── playaos_my_resolved_packing_list ─────────────────────────────
  server.registerTool(
    "playaos_my_resolved_packing_list",
    {
      title: "Your full packing list",
      annotations: READS,
      description:
        "Your complete packing list: the curated base, plus anything your camp added, plus your own items, with " +
        "your have/need/packed status on each. Filtered to your shelter type when we can determine it. Requires " +
        "your personal account (a pk_user_* API key or an OAuth connector).",
      inputSchema: {
        year: z.number().int().optional(),
        shelter: z.enum(SHELTER_TYPES).optional(),
      },
      _meta: requiredAccountToolMeta(),
    },
    (input, extra) =>
      withAccount(extra, (account) =>
        safeHandler(async () => {
          const year = input.year ?? new Date().getUTCFullYear();
          const items = await getResolvedPackingList({
            supabaseUserId: account.supabaseUserId,
            orgId: null,
            year,
            shelter: input.shelter ?? null,
          });
          return { items, year, total: items.length };
        }),
      ),
  );
```

**Note:** `orgId` is null here because the personal account has no single org. Threading a camp layer into this tool requires an org selector and is deliberately out of scope; the portal member page (which does have org context) is the surface that gets all three layers.

- [ ] **Step 5: Add the discovery test**

`playaos_my_resolved_packing_list` is registered by `registerPublicReadTools`, so its discovery-test entry belongs in `packages/mcp/src/tools/public-read.test.ts` — not `public.test.ts`, which tests the separate `registerPublicTools` registrar. Add it to that file's list of expected tool names.

Two other test files assert a total registered-tool count across every registrar and will need bumping by one: `packages/mcp/src/tools/annotations.test.ts` and `packages/mcp/src/tools/hosted-security.test.ts`. Both currently mock `@playa-os/db` as an empty object; since `public.ts`'s top-level import list now includes `SHELTER_TYPES` (evaluated at module load via `z.enum(SHELTER_TYPES)` in the tool registration), an empty mock makes `SHELTER_TYPES` `undefined` and the registrar throws when these files import and call it. Extend both mocks to return the real `SHELTER_TYPES` array (`["rv", "shiftpod", "tent", "hexayurt", "other", "car", "truck", "van", "trailer"]`) rather than an empty object.

It does not get a widget in `packages/mcp/src/tools/widgets.test.ts` — it is data for the model, matching the `playaos_playa_stats` precedent.

- [ ] **Step 6: Run tests to verify they pass**

Run: `pnpm vitest run packages/mcp/src/tools/ --pool=forks`
Expected: PASS.

- [ ] **Step 7: Commit**

```bash
git add packages/mcp/src/tools/
git commit -m "feat(mcp): filter the packing template by shelter and expose the resolved list"
```

---

## Task 9: Public API reads the table

**Files:**
- Modify: `services/api/src/routes/public/packing-list.ts`
- Test: `services/api/src/routes/public/packing-list.test.ts`

**Interfaces:**
- Consumes: `getPackingTemplate` from Task 7.
- Produces: unchanged response shape — `{ categories: [{ name, items: [{ name, notes }] }] }`.

- [ ] **Step 1: Write the failing test**

```ts
// services/api/src/routes/public/packing-list.test.ts
import { describe, expect, it, vi } from "vitest";

const getPackingTemplate = vi.hoisted(() => vi.fn());
vi.mock("@playa-os/db", () => ({ getPackingTemplate }));

import app from "../../index";

describe("GET /api/public/packing-list", () => {
  it("serves the template table, not a compiled-in constant", async () => {
    getPackingTemplate.mockResolvedValue([
      { category: "Water", name: "Water", notes: "1.5 gal/person/day", slug: "water/water" },
    ]);
    const res = await app.request("/api/public/packing-list");
    expect(getPackingTemplate).toHaveBeenCalled();
    const body = (await res.json()) as { categories: Array<{ name: string }> };
    expect(body.categories[0].name).toBe("Water");
  });

  it("passes the shelter query param through", async () => {
    getPackingTemplate.mockResolvedValue([]);
    await app.request("/api/public/packing-list?shelter=shiftpod");
    expect(getPackingTemplate).toHaveBeenCalledWith("shiftpod");
  });

  it("ignores an invalid shelter param instead of erroring a public endpoint", async () => {
    getPackingTemplate.mockResolvedValue([]);
    await app.request("/api/public/packing-list?shelter=castle");
    expect(getPackingTemplate).toHaveBeenCalledWith(null);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm vitest run services/api/src/routes/public/packing-list.test.ts --pool=forks`
Expected: FAIL — the route still imports `DEFAULT_PACKING_LIST`.

- [ ] **Step 3: Rewrite the route**

Read the current file first — it is short. Replace its contents:

```ts
// services/api/src/routes/public/packing-list.ts
import { SHELTER_TYPES, getPackingTemplate } from "@playa-os/db";
import { Hono } from "hono";

/**
 * Public canonical Burning Man packing list (PLA-850) — now reads the curated
 * packing_template_items table instead of a compiled-in constant, so an edit to
 * the base list reaches this endpoint without a deploy. No DB write, no auth.
 * Consumed by the public web app, the public MCP, and AI-platform skills.
 */
export const publicPackingList = new Hono();

function parseShelter(value: string | undefined): string | null {
  // A public, unauthenticated endpoint: an invalid value is coerced to "unfiltered"
  // rather than erroring, so a malformed query string never breaks the page.
  return value && (SHELTER_TYPES as readonly string[]).includes(value) ? value : null;
}

publicPackingList.get("/", async (c) => {
  const items = await getPackingTemplate(parseShelter(c.req.query("shelter")));
  const byCategory = new Map<string, Array<{ name: string; notes: string | null }>>();
  for (const item of items) {
    const bucket = byCategory.get(item.category) ?? [];
    bucket.push({ name: item.name, notes: item.notes });
    byCategory.set(item.category, bucket);
  }
  const categories = [...byCategory].map(([name, catItems]) => ({ name, items: catItems }));
  return c.json({ categories });
});
```

Keep the response shape byte-identical to the old constant — `src/lib/marketing/packing.ts` normalizes `{ categories: [{ name, items: [{ name, notes }] }] }` and the marketing page renders it. A shape change breaks both silently, because that normalizer drops malformed entries rather than throwing.

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm vitest run services/api/src/routes/public/packing-list.test.ts --pool=forks`
Expected: PASS, 3 tests.

- [ ] **Step 5: Commit**

```bash
git add services/api/src/routes/public/
git commit -m "feat(api): serve the packing list from the template table"
```

---

## Task 10: Dedupe dry-run reporter

**Files:**
- Create: `scripts/packing-dedupe-dry-run.ts`
- Test: `scripts/packing-dedupe-dry-run.test.ts`

**Interfaces:**
- Consumes: `DEFAULT_PACKING_LIST` (still present at this point), `packingTemplateItems`.
- Produces: `classifyCampRow(row, baseNames, hasStatus): "keep" | "delete" | "override"` and a CLI that prints per-org counts.

The migration in Task 11 deletes rows in every existing org. This task exists so those counts can be read before anything is written.

- [ ] **Step 1: Write the failing test**

```ts
// scripts/packing-dedupe-dry-run.test.ts
import { describe, expect, it } from "vitest";

import { classifyCampRow } from "./packing-dedupe-dry-run";

const baseNames = new Map([["Goggles", "dust-weather/goggles"]]);

describe("classifyCampRow", () => {
  it("keeps a row with no base counterpart", () => {
    expect(classifyCampRow({ name: "Camp shade shift", notes: null }, baseNames, false)).toBe("keep");
  });

  it("deletes an untouched, unedited duplicate of a base item", () => {
    expect(classifyCampRow({ name: "Goggles", notes: null }, baseNames, false)).toBe("delete");
  });

  it("converts an edited duplicate to an override rather than deleting the edit", () => {
    expect(classifyCampRow({ name: "Goggles", notes: "Camp has spares" }, baseNames, false)).toBe("override");
  });

  it("converts a duplicate that a member has status on, even when unedited", () => {
    // Deleting this row orphans a member's checkmark. Status outranks tidiness.
    expect(classifyCampRow({ name: "Goggles", notes: null }, baseNames, true)).toBe("override");
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm vitest run scripts/packing-dedupe-dry-run.test.ts --pool=forks`
Expected: FAIL — module not found.

- [ ] **Step 3: Write the classifier and CLI**

```ts
// scripts/packing-dedupe-dry-run.ts
/**
 * Reports what the camp-copy dedupe migration would do, per org, without writing.
 *
 * The migration deletes rows in every existing org. That is safe only because the
 * delete branch is triple-guarded, and this script is how those guards are checked
 * against real data before the migration runs.
 *
 * Run: pnpm tsx scripts/packing-dedupe-dry-run.ts
 */
export type Disposition = "keep" | "delete" | "override";

export interface CampRow {
  name: string;
  notes: string | null;
}

/**
 * `baseNames` maps a base item's exact name to its slug. Matching is exact: the old
 * DEFAULT_PACKING_LIST is a fixed input committed in git, so exact matching is
 * testable and predictable in a way that fuzzy matching would not be.
 */
export function classifyCampRow(row: CampRow, baseNames: Map<string, string>, hasStatus: boolean): Disposition {
  const slug = baseNames.get(row.name);
  if (!slug) return "keep";
  if (hasStatus) return "override";
  if (row.notes !== null && row.notes !== "") return "override";
  return "delete";
}
```

Then add a `main()` that reads every org's `packing_list_items`, builds `baseNames` by joining the old `DEFAULT_PACKING_LIST` names to their generated slugs, checks `member_packing_items` for status, and prints a per-org table of `keep / delete / override` counts plus a grand total.

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm vitest run scripts/packing-dedupe-dry-run.test.ts --pool=forks`
Expected: PASS, 4 tests.

- [ ] **Step 5: Run it against a real database and record the output**

Run: `pnpm tsx scripts/packing-dedupe-dry-run.ts`
Paste the per-org counts into the PR description. **Do not proceed to Task 11 until this has been run and read.**

- [ ] **Step 6: Commit**

```bash
git add scripts/packing-dedupe-dry-run.ts scripts/packing-dedupe-dry-run.test.ts
git commit -m "feat(scripts): report what the packing dedupe migration would change"
```

---

## Task 11: The camp-copy dedupe migration

**Files:**
- Create: `supabase/migrations/<timestamp>_packing_camp_copy_dedupe.sql`
- Test: `packages/db/src/schema/packing-dedupe-migration.test.ts`

**Interfaces:**
- Consumes: the classification rules from Task 10.
- Produces: no TypeScript. Existing camps composed against the base.

- [ ] **Step 1: Create the file**

Run: `supabase migration new packing_camp_copy_dedupe`

- [ ] **Step 2: Write the failing test**

```ts
// packages/db/src/schema/packing-dedupe-migration.test.ts
import { describe, expect, it } from "vitest";

import { globSync, readFileSync } from "node:fs";
import { join } from "node:path";

const root = join(import.meta.dirname, "../../../..");
const [file] = globSync("supabase/migrations/*_packing_camp_copy_dedupe.sql", { cwd: root });
const sql = readFileSync(join(root, file), "utf8");

describe("camp copy dedupe migration", () => {
  it("guards the delete on all three conditions", () => {
    // Any one of these missing turns a targeted cleanup into data loss.
    const deleteStmt = sql.slice(sql.indexOf("DELETE FROM"));
    expect(deleteStmt).toMatch(/overrides_slug IS NULL/i);
    expect(deleteStmt).toMatch(/NOT EXISTS/i);
    expect(deleteStmt).toMatch(/notes IS NULL OR .*notes = ''/i);
  });

  it("converts before it deletes", () => {
    // Ordering matters: a delete that runs first removes the rows the UPDATE
    // was supposed to preserve.
    expect(sql.indexOf("UPDATE public.packing_list_items")).toBeLessThan(sql.indexOf("DELETE FROM"));
  });
});
```

- [ ] **Step 3: Run test to verify it fails**

Run: `pnpm vitest run packages/db/src/schema/packing-dedupe-migration.test.ts --pool=forks`
Expected: FAIL — file is empty.

- [ ] **Step 4: Write the migration**

```sql
-- Fold each existing camp's frozen copy of the old packing list into the composed model.
--
-- Camps seeded before the template existed hold a physical copy of the 301-item list. Under
-- composition those rows would duplicate the new base, so each is classified:
--
--   no base counterpart                       -> keep as a camp add
--   matches base, unedited, no member status  -> delete (the base now covers it)
--   matches base, edited notes                -> convert to an override
--   matches base, has member status           -> convert to an override, preserve the status
--
-- Ordering is load-bearing: the UPDATE runs first, so the DELETE cannot remove a row the
-- UPDATE was meant to preserve. Run scripts/packing-dedupe-dry-run.ts first and read the counts.

set lock_timeout = '2s';
set statement_timeout = '120s';

-- 1. Carry member status onto the new slug-keyed store before touching any row.
INSERT INTO public.packing_item_status (supabase_user_id, slug, year, status)
SELECT p.supabase_user_id, t.slug, mpi.year, mpi.status
FROM public.member_packing_items mpi
JOIN public.packing_list_items pli ON pli.id = mpi.item_id AND pli.org_id = mpi.org_id
JOIN public.packing_template_items t ON t.name = pli.name
JOIN public.profiles p ON p.id = mpi.user_id AND p.org_id = mpi.org_id
WHERE p.supabase_user_id IS NOT NULL
ON CONFLICT (supabase_user_id, slug, year) DO NOTHING;

-- 2. Convert edited or status-bearing duplicates into overrides.
UPDATE public.packing_list_items pli
SET overrides_slug = t.slug
FROM public.packing_template_items t
WHERE t.name = pli.name
  AND pli.overrides_slug IS NULL
  AND (
    (pli.notes IS NOT NULL AND pli.notes <> '')
    OR EXISTS (SELECT 1 FROM public.member_packing_items m WHERE m.item_id = pli.id)
  );

-- 3. Delete the remainder: exact-name duplicates with no edit, no override, and no status.
DELETE FROM public.packing_list_items pli
USING public.packing_template_items t
WHERE t.name = pli.name
  AND pli.overrides_slug IS NULL
  AND (pli.notes IS NULL OR pli.notes = '')
  AND NOT EXISTS (SELECT 1 FROM public.member_packing_items m WHERE m.item_id = pli.id);

-- 4. Drop the now-redundant per-org status tables. Their contents moved in step 1.
DROP TABLE public.member_packing_items;
DROP TABLE public.member_custom_packing_items;

-- 5. Remove categories left with no items, so the portal does not render empty headings.
DELETE FROM public.packing_list_categories c
WHERE NOT EXISTS (SELECT 1 FROM public.packing_list_items i WHERE i.category_id = c.id);
```

**Warning for the implementer:** step 4 drops `member_custom_packing_items` without migrating it. Before writing this, check whether any rows exist. If they do, they are personal adds and must be moved into `personal_items` with a `me:<uuid>` slug first — add that INSERT above the DROP. If the table is empty in prod, say so in the migration comment with the date you checked.

- [ ] **Step 5: Run test to verify it passes**

Run: `pnpm vitest run packages/db/src/schema/packing-dedupe-migration.test.ts --pool=forks`
Expected: PASS, 2 tests.

- [ ] **Step 6: Run the RLS suite**

Run: `pnpm test:rls`
Expected: PASS. Dropping two tables removes their policies; confirm nothing else referenced them.

- [ ] **Step 7: Commit**

```bash
git add supabase/migrations packages/db/src/schema/packing-dedupe-migration.test.ts
git commit -m "feat(db): fold existing camp packing copies into the composed model"
```

---

## Task 12: Retire the old seed path

**Files:**
- Modify: `packages/db/src/seed/seed-org-lists.ts`, `packages/db/src/seed/seed-org-lists.test.ts`
- Modify: `packages/db/src/index.ts`
- Modify: `apps/platform/src/app/orgs/new/actions.ts:116-119`
- Modify: `scripts/seed-reviewer-demo.ts:36,172`
- Delete: `packages/db/src/seed/default-packing-list.ts`

**Interfaces:**
- Consumes: nothing new.
- Produces: `seedDefaultChecklist` remains exported; `seedDefaultPackingList` no longer exists.

- [ ] **Step 1: Write the failing test**

```ts
// append to packages/db/src/seed/seed-org-lists.test.ts
import * as seedModule from "./seed-org-lists";

describe("seedDefaultPackingList removal", () => {
  it("no longer exists — new orgs compose against the template instead of copying it", () => {
    expect("seedDefaultPackingList" in seedModule).toBe(false);
  });

  it("still seeds the checklist, which is a different domain and unaffected", () => {
    expect(typeof seedModule.seedDefaultChecklist).toBe("function");
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm vitest run packages/db/src/seed/seed-org-lists.test.ts --pool=forks`
Expected: FAIL — the export is still present.

- [ ] **Step 3: Remove the function and its callers**

Delete `seedDefaultPackingList` from `seed-org-lists.ts` and the `DEFAULT_PACKING_LIST` import. Delete `packages/db/src/seed/default-packing-list.ts`. Remove the call and import in `apps/platform/src/app/orgs/new/actions.ts` and `scripts/seed-reviewer-demo.ts`. Delete the tests in `seed-org-lists.test.ts` that covered the removed function.

Removing rather than leaving a no-op: a function named "seed the default packing list" that seeds nothing is a trap for the next reader.

In `packages/db/src/index.ts`, remove these two export lines — both name symbols this step deletes, so leaving them breaks every consumer of `@playa-os/db`:

```ts
export {
  DEFAULT_PACKING_LIST,
  type DefaultListCategory,
  type DefaultListItem,
} from "./seed/default-packing-list";
export { seedDefaultChecklist, seedDefaultPackingList } from "./seed/seed-org-lists";
```

Replace the second line with:

```ts
export { seedDefaultChecklist } from "./seed/seed-org-lists";
```

- [ ] **Step 4: Verify nothing still references the deleted symbols**

Run: `grep -rn "DEFAULT_PACKING_LIST\|seedDefaultPackingList" --include='*.ts' --include='*.tsx' . --exclude-dir=node_modules --exclude-dir=.worktrees`
Expected: no output.

- [ ] **Step 5: Run the full suite**

Run: `pnpm test -- --run --pool=forks`
Expected: PASS, no failures.

- [ ] **Step 6: Commit**

```bash
git add -A
git commit -m "refactor(db): retire the copy-on-seed packing list"
```

---

## Task 12.5 note: verify Task 9's import survives this task

Task 9 imports `getPackingTemplate` from `@playa-os/db`. That symbol comes from Task 7's barrel-export step into `packages/db/src/queries/index.ts`, which this task does not touch. Confirm at Step 4 above that the grep for deleted symbols does not also flag `getPackingTemplate` or `getResolvedPackingList` — it should not, since neither name matches the grep pattern, but this is the seam between two tasks and worth a deliberate look rather than trusting the grep alone.

---

## Task 13: ADR and docs

**Files:**
- Create: `docs/decisions/065-packing-list-composition.md`
- Modify: `CLAUDE.md`
- Modify: `context/evolution/changelog.md`

**Interfaces:** none.

- [ ] **Step 1: Confirm the ADR number**

Run: `ls docs/decisions/ | tail -3`
Use the next unused number; the filename carries no `ADR-` prefix.

- [ ] **Step 2: Write the ADR**

Match the format of `docs/decisions/001`–`006`. Record: the copy-on-seed problem, the three-layer decision, why identity is a slug and not a uuid, why two hide tables instead of one nullable-owner table, and the rejected alternatives (keeping the list a TypeScript const; reusing `packing_catalog_items` as the base).

- [ ] **Step 3: Update CLAUDE.md**

Add to the Database section: the packing base lives in `packing_template_items` and is composed at read time with the camp and personal layers; `seedDefaultPackingList` no longer exists; new packing items go in `packages/db/src/seed/packing-template/source.ts` and must cite anything numeric or contested.

- [ ] **Step 4: Append to the context-mesh changelog**

Per `.cursor/rules/context-mesh.mdc`, add an entry to `context/evolution/changelog.md`.

- [ ] **Step 5: Commit**

```bash
git add docs/decisions CLAUDE.md context/evolution/changelog.md
git commit -m "docs: ADR for three-layer packing list composition"
```

---

## Task 14: Seed the packing template (final-review Critical fix)

**Added after the final whole-branch review, not part of the original 13-task plan.** The review found `seedPackingTemplate()` (Task 4) has zero callers anywhere in the repo — no migration inserts template rows, `package.json`'s `db:seed` points at a file that doesn't exist, and no CI/deploy step calls it. On merge, `packing_template_items` ships with zero rows: `/api/public/packing-list` returns `{ categories: [] }`, `playaos_get_packing_template` and `playaos_my_resolved_packing_list` return nothing, and the marketing packing page silently renders empty — a live regression from the static `DEFAULT_PACKING_LIST` this branch deletes.

**Why not just call `seedPackingTemplate()` from a deploy hook.** This repo's only prod-mutation path from CI is Supabase's GitHub integration applying `supabase/migrations/*.sql` on merge to main (documented repo behavior) — there is no existing "run this TypeScript after migrations apply" step to hang a runtime call off of, and inventing one is a bigger, riskier change than this fix warrants. Instead: generate a SQL migration containing literal `INSERT ... ON CONFLICT (slug) DO UPDATE` statements for every row `generateTemplateRows()` currently produces, matching the seeder's own upsert shape exactly. The seeder is already an idempotent upsert-by-slug (Task 4), so a generated SQL block encoding the same rows is safe to re-run and consistent with how every other piece of prod-visible data in this repo gets there.

**This content will go stale the moment `source.ts` changes without a matching regeneration** — that's an accepted, documented tradeoff (content curation stays in tested TypeScript; population is a deliberate, re-run-when-needed step), not an oversight. A test pins the migration's data against the generator's current output specifically so that drift is loud (a failing test) rather than silent.

**Files:**
- Create: `scripts/generate-packing-template-seed-sql.ts`
- Create: `supabase/migrations/<timestamp>_seed_packing_template.sql`
- Test: `packages/db/src/schema/packing-template-seed.test.ts`

**Interfaces:**
- Consumes: `generateTemplateRows()`, `TemplateRow` from `packages/db/src/seed/packing-template/generator.ts`.
- Produces: no new TypeScript export. A migration file with real data.

- [ ] **Step 1: Write the failing test**

```ts
// packages/db/src/schema/packing-template-seed.test.ts
import { describe, expect, it } from "vitest";

import { globSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { generateTemplateRows } from "../seed/packing-template/generator";

const root = join(import.meta.dirname, "../../../..");
const [file] = globSync("supabase/migrations/*_seed_packing_template.sql", { cwd: root });

describe("packing template seed migration", () => {
  it("exists", () => {
    expect(file, "run scripts/generate-packing-template-seed-sql.ts to create it").toBeTruthy();
  });

  it("has one INSERT VALUES row per item the generator currently produces", () => {
    // A count mismatch means source.ts changed after this migration was generated — the migration
    // is stale and must be regenerated (a new migration, not an edit to this one — Supabase never
    // re-runs an applied file). This test is the tripwire for that drift.
    const sql = readFileSync(join(root, file), "utf8");
    const rows = generateTemplateRows();
    const valueLines = sql.match(/^\s*\(/gm) ?? [];
    expect(valueLines.length, "migration row count vs. generateTemplateRows() output").toBe(rows.length);
  });

  it("every generated slug appears in the migration text", () => {
    // Complements the count check: catches a swap (same count, wrong rows) that a bare count
    // comparison would miss.
    const sql = readFileSync(join(root, file), "utf8");
    const rows = generateTemplateRows();
    const missing = rows.filter((r) => !sql.includes(`'${r.slug}'`)).map((r) => r.slug);
    expect(missing, "slugs missing from the seed migration").toEqual([]);
  });

  it("upserts on slug, matching seedPackingTemplate's own conflict target", () => {
    const sql = readFileSync(join(root, file), "utf8");
    expect(sql).toMatch(/ON CONFLICT\s*\(\s*slug\s*\)\s*DO UPDATE/i);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm vitest run packages/db/src/schema/packing-template-seed.test.ts --pool=forks`
Expected: FAIL — no file matches the glob.

- [ ] **Step 3: Write the codegen script**

```ts
// scripts/generate-packing-template-seed-sql.ts
/**
 * Emits an INSERT ... ON CONFLICT (slug) DO UPDATE statement, one VALUES row per item, for every
 * row generateTemplateRows() currently produces — matching packing-template/index.ts's
 * seedPackingTemplate() upsert shape exactly, so a migration built from this output behaves
 * identically to calling the seeder function, without needing a TypeScript execution step in the
 * Supabase migration pipeline.
 *
 * Run: pnpm tsx scripts/generate-packing-template-seed-sql.ts > /tmp/seed.sql
 * then paste /tmp/seed.sql's content into a new migration (supabase migration new seed_packing_template).
 *
 * Re-run and regenerate a NEW migration whenever source.ts changes — never edit an already-applied
 * migration file; Supabase does not re-run it.
 */
import { generateTemplateRows } from "../packages/db/src/seed/packing-template/generator";

function sqlString(value: string | null): string {
  if (value === null) return "NULL";
  return `'${value.replace(/'/g, "''")}'`;
}

function sqlTextArray(values: string[]): string {
  if (values.length === 0) return "ARRAY[]::text[]";
  return `ARRAY[${values.map((v) => sqlString(v)).join(", ")}]::text[]`;
}

function sqlNumber(value: number | null): string {
  return value === null ? "NULL" : String(value);
}

const rows = generateTemplateRows();

const values = rows
  .map(
    (r) =>
      `  (${sqlString(r.slug)}, ${sqlString(r.category)}, ${sqlString(r.name)}, ${sqlString(r.notes)}, ` +
      `${sqlTextArray(r.shelters)}, ${sqlNumber(r.qty)}, ${sqlString(r.unit)}, ${sqlString(r.source)}, ` +
      `${sqlString(r.contested)}, ${r.sortOrder})`,
  )
  .join(",\n");

const sql = `-- Seed the curated packing template base (${rows.length} items). Generated by
-- scripts/generate-packing-template-seed-sql.ts from packages/db/src/seed/packing-template/source.ts
-- — do not hand-edit. Regenerating this file after a source.ts change requires a NEW migration;
-- Supabase never re-runs an already-applied one. packing-template-seed.test.ts pins this file's
-- row count and slugs against the generator's current output so that drift fails loudly.
--
-- Upsert-by-slug, matching seedPackingTemplate()'s own conflict target — safe to re-run.

set lock_timeout = '2s';
set statement_timeout = '60s';

INSERT INTO public.packing_template_items (slug, category, name, notes, shelters, qty, unit, source, contested, sort_order)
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
  sort_order = excluded.sort_order;
`;

process.stdout.write(sql);
```

- [ ] **Step 4: Generate the migration**

```bash
supabase migration new seed_packing_template
pnpm tsx scripts/generate-packing-template-seed-sql.ts > "$(ls -t supabase/migrations/*_seed_packing_template.sql | head -1)"
```

- [ ] **Step 5: Run test to verify it passes**

Run: `pnpm vitest run packages/db/src/schema/packing-template-seed.test.ts --pool=forks`
Expected: PASS, 4 tests.

- [ ] **Step 6: Verify locally end to end**

Run `pnpm test:rls` (or `supabase db reset --local` directly) and confirm `SELECT count(*) FROM packing_template_items;` returns the same count as `generateTemplateRows().length`. This is the one thing a unit test cannot prove — that the generated SQL actually parses and applies cleanly against real Postgres, including the array literals and every escaped quote in `notes`/`contested` text.

- [ ] **Step 7: Commit**

```bash
git add scripts/generate-packing-template-seed-sql.ts supabase/migrations packages/db/src/schema/packing-template-seed.test.ts
git commit -m "fix(db): seed the packing template base via migration

seedPackingTemplate() had no caller anywhere in the repo -- the base table
shipped empty, so the public packing page, MCP tools, and ChatGPT connector
all returned nothing on merge. Generates the seed data as a real migration
(this repo's only prod-mutation path from CI) rather than inventing a
deploy-time TypeScript execution step. A test pins the migration's row
count and slugs against generateTemplateRows()'s current output so a
future source.ts edit without a matching regeneration fails loudly."
```

**Note for whoever runs Task 11's dedupe migration later:** this migration must apply *before* the dedupe migration, so `packing_template_items` is populated when the dedupe's name-matching joins run. If this branch is split (seeding ships now, dedupe migration ships later), that ordering is automatic — Supabase applies migrations in timestamp order, and this one's timestamp will predate the dedupe migration's.

---

## Self-Review

**Spec coverage.** Global base table → Task 1, 2. Content rebuild with citations and contested handling → Task 3. Seed loader → Task 4. Resolver and merge rules → Task 5. Shelter inference including the multi-camp abstention → Task 6. Composition reads, `overrides_slug`, status unification → Task 7. MCP shelter param and resolved-list tool → Task 8. Public API → Task 9. Dry run → Task 10. Migration with all four dedupe branches → Task 11. Deprecations → Task 12. ADR → Task 13. No spec section is unimplemented.

**Known gaps handed to the implementer, deliberately.** Task 3's source data is a verified spine, not the full set — the plan states the rule and the tests enforce coverage, but the remaining items must be drawn from the archived research rather than invented here. Task 6's assignment query needs a `profiles` join written against the real schema. Task 11 step 4 requires checking whether `member_custom_packing_items` has rows before dropping it. Each is called out at its step.

**Correction (found during Task 7 implementation):** the claim above that the marketing dashboard organizer "keeps working through Task 11 because the composed reader is additive" was wrong. It's true of the *new* tables, but Task 7 also *removes* `personal_items.status` — a destructive change, not additive — and `packages/db/src/queries/packing-organizer.ts` (backing `/dashboard/packing/organizer` and the `playaos_my_packing_list` MCP tool) read and wrote that column directly. Task 7 therefore had to patch `packing-organizer.ts` to read/write `packing_item_status` instead (by the same `me:<uuid>` slug and current-year scoping the migration's own carry-forward INSERT already uses), or the dashboard route would have broken the moment this branch merged. This is now in Task 7's actual file list, not deferred.

**Still not covered by any task, and intentionally so:** the portal member page (`apps/portal/src/app/member/packing/`) and the marketing dashboard organizer still read the old per-org/global tables directly rather than composing through `getResolvedPackingList` — they see only their own layer, not the merged three-layer view. Migrating them to the composed reader is UI work with its own testing surface and does not belong in this plan; today's fix only kept them from breaking, it didn't give them the new composition.
