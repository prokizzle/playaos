# Migration field-mapping design (WAFW → PlayaOS)

**Date:** 2026-06-23
**Issue:** [PLA-829](https://linear.app/feelingmindful/issue/PLA-829)
**Status:** Proposed — open questions below need answers before implementation.
**Depends on:** PLA-204 (connect, done), PLA-205 (inspect), PLA-207 (execute), PLA-209 (session).

## Problem

The migration wizard (`apps/platform/.../migration`) imports a source Supabase project's
data into a PlayaOS org. The primary source is **WAFW** (waffles-admin), whose schema
**differs** from PlayaOS — PlayaOS is a *port* of WAFW and renamed/restructured tables and
columns during the port. The wizard's `map-users` step only resolves **user identities**;
nothing owns **table/column-level field mapping**. Step 1 (PLA-204) was just corrected to
introspect the source's *actual* tables instead of asserting PlayaOS's schema, which
surfaced this gap.

PlayaOS's own port migrations are the evidence for the WAFW→PlayaOS deltas:

| Migration | Delta | Mapping implication |
|---|---|---|
| `00024_migrate_members_to_profiles` | `members` table → `profiles` | table rename; `profiles.id` historically = `members.auth_user_id` |
| `00025_migrate_fks_to_user_id` | `*_member_id` → `*_user_id` across ~9 tables | FK **value** remap through `members.id → auth_user_id → profiles.id` |
| `00064_split_emergency_contact` | one text col → `emergency_contact_{name,relationship,phone}` | 1→N **split** transform |
| name split | `name` → `first_name`/`last_name` (`name` becomes GENERATED) | 1→N split; never write the GENERATED `name` |
| `payment_line_items` → `dues_payments` | table rename (lingering FK names confirm) | table rename |

The single biggest structural delta: **WAFW is single-tenant; every PlayaOS tenant table has
`org_id` NOT NULL**. There is no `org_id` source — it must be stamped as a constant on every
imported row.

## Recommendation

Add a dedicated **`map-fields`** wizard step between `connect` and `inspect`, driven by a
typed, per-table `MappingPlan` config (column renames + 1→N split transforms + `org_id`
stamping + FK-remap directives). Seed the plan from a hardcoded **WAFW default profile**
reconstructed from the `migrate_*` deltas, then let the operator review/override it against
the **live source schema** captured by extending step-1 introspection to read
`definitions[table].properties`. Default extra-source-column policy is **warn + drop**;
the hard failures are an **unsatisfied required (NOT NULL) target column** or a mapping that
writes to a **GENERATED column** (e.g. `profiles.name`).

## Mapping model (AC1)

Named transforms (not free-form expressions) keep every unit testable and avoid shipping an
eval engine into the platform app.

```ts
// apps/platform/src/lib/migration-mapping-types.ts (no "use server"/"use client" — crosses RSC)

type ColumnMapping =
  | { kind: "rename"; sourceColumn: string; targetColumn: string }
  | { kind: "copy"; sourceColumn: string; targetColumn: string }
  | { kind: "split"; sourceColumn: string; transform: SplitTransformId; targetColumns: string[] }
  | { kind: "constant"; targetColumn: string; value: string }      // org_id stamp, directory_name_display='name'
  | { kind: "generated"; targetColumn: string; generator: GeneratorId } // referral_code, new_uuid
  | { kind: "drop"; sourceColumn: string; reason?: string };

type SplitTransformId = "split_name_on_first_space" | "parse_emergency_contact";
type GeneratorId = "referral_code" | "new_uuid";

type FkRemap = {
  sourceColumn: string;                    // member_id, referred_by_member_id, owner_member_id
  targetColumn: string;                    // user_id, referred_by_user_id, owner_user_id
  resolveVia: "member_id_to_profile_id";   // members.id → members.auth_user_id → profiles.id (map-users output)
  onUnresolved: "set_null" | "skip_row" | "fail";
};

type TableMapping = {
  sourceTable: string;
  targetTable: TargetTableName;
  enabled: boolean;
  idStrategy:
    | { kind: "source_column"; column: string } // profiles.id = members.auth_user_id
    | { kind: "remap_table" }                   // new uuid + id-remap record
    | { kind: "auto" };                         // defaultRandom child PK
  columns: ColumnMapping[];
  fkRemaps: FkRemap[];
  unmappedSourcePolicy?: "drop" | "warn" | "fail";
};

type MappingPlan = {
  version: 1;
  sourceProfile: "wafw" | "custom";
  unmappedSourcePolicy: "drop" | "warn" | "fail"; // plan-wide default = "warn"
  tables: TableMapping[];
};
```

## Where it lives (AC2)

A **new `map-fields` step at index 1** (between `connect` at 0 and `inspect`, which shifts to
2), ordering: `connect → map-fields → inspect/dry-run → map-users → execute → verify`. Do
**not** fold mapping into PLA-205's inspect — a dry-run
preview is meaningless until a mapping exists to preview *through*, so mapping is upstream of
inspect. The `useReducer` wizard is built to take a new step cheaply: add a `STEPS` entry, a
`WizardState.mappingPlan` slice + `SET_MAPPING_PLAN` action (mirroring `SET_CONNECTION`), a
`useMigrationWizard` accessor pair, a `StepPanel` branch + panel, and `canEnter`/`canAdvance`
gating that blocks advancing until the plan validates. `map-users` stays narrowly on identity
resolution and feeds `FkRemap.resolveVia`. Plan persists via the PLA-209 durable session (its
intended cross-step owner), or wizard client state for v1.

## Capturing WAFW's schema (AC3)

Extend step-1 `introspectSourceTables()` rather than adding a second mechanism. It already
fetches `${baseUrl}/rest/v1/` as `application/openapi+json` and keys off `spec.definitions`,
but discards everything except `Object.keys`. `definitions[table].properties` carries each
column's name + JSON-schema type + format — the exact source contract the mapper's LHS needs:

```ts
type SourceColumn = { name: string; type: string; nullable: boolean; format?: string };
type SourceTableSchema = { name: string; columns: SourceColumn[] };
```

`nullable` inferred from the table's `required[]` list. **Read the full table set** for mapping
(re-introspect via the sealed `sessionHandle` — schema read is cheap, no counts) rather than the
50-table `TABLE_PREVIEW_LIMIT` count-preview cap. The per-column schema powers auto-suggested
mappings (exact-name → copy; known deltas pre-filled from the seeded WAFW profile) and
unmapped-column detection (source columns present in introspection, absent from the plan).

## Unmapped / required policy (AC4) — asymmetric by direction

- **Extra SOURCE columns** (in WAFW, no mapping): default **`warn` + drop**, surfaced in the
  dry-run summary ("N source columns will be dropped: […]"). Per-table override to `fail`
  (strict) or `drop` (silent, known junk). WAFW carries fields PlayaOS intentionally doesn't
  model, so `fail`-on-any would make every real migration fail; silent drop loses data
  invisibly — `warn` balances both.
- **Unsatisfied required TARGET columns** (NOT NULL, no mapping/constant/generator): the **only
  hard `fail`**, blocks leaving `map-fields`. Concrete blockers from the schema:
  `profiles.email` (citext), `profiles.referral_code` (NOT NULL + globally UNIQUE → must be a
  `generated` mapping), `profiles.org_id` (no WAFW source → must be a `constant`),
  `member_camp_years.year` / `applications.year` (NOT NULL, no default → must map/derive).
  `first_name`/`last_name` default `''` so are satisfiable.
- **GENERATED columns** (`profiles.name`): reject any attempt to map *to* them — the importer
  must never write `name`.

## Target contract — insert order + constraints the execute step must satisfy

The target org already exists — the wizard runs in its context, so `org_id` is the existing
org (stamped as a constant), **not** an inserted row. FK dependency order *within the import*:
`profiles → [applications, member_camp_years, shelters,
payments] → [shelter_assignments, dues_payments]`. `profiles.referred_by_user_id` is a self-FK
— insert profiles first, then patch referrers (or defer the self-FK). Every target table needs
its `org_id` constant auto-injected. Unique keys that double as import dedup (verbatim from
the schema): `member_camp_years (user_id, year, org_id)`, `applications (user_id, year)`,
`payments.givebutter_transaction_id`, `dues_payments.givebutter_ticket_id`,
`shelter_assignments (shelter_id, user_id)`.

> The asymmetry — `applications` omits `org_id` from its unique key while `member_camp_years`
> includes it — is faithful to the real constraints (`applications_user_id_year_key` vs
> `member_camp_years_user_id_year_org_id_key`). It is **not** a cross-tenant collision risk: a
> `user_id` is a `profiles.id`, and a profile belongs to exactly one org, so `(user_id, year)` is
> already implicitly org-scoped. The `org_id` in `member_camp_years`' key is redundant-but-harmless.

## Resolved decisions (ratified 2026-06-23)

1. **`profiles.id` strategy → source `auth_user_id`.** `profiles.id = members.auth_user_id` (the
   00024 behavior), preserving existing auth links; `map-users` reuses existing `auth.users`.
   `idStrategy` for the profiles `TableMapping` = `{ kind: "source_column", column: "auth_user_id" }`,
   with the orphan fallback below.
2. **Orphan members (`auth_user_id IS NULL`) → create Supabase auth users now.** During execute,
   provision a Supabase auth user per orphan (reuse the `bulkCreateUsers` path) and use the new
   auth id as `profiles.id`. So the effective id strategy is "use `auth_user_id` if present, else
   create an auth user and use its id"; `FkRemap.onUnresolved` for member FKs defaults to `fail`
   (every member resolves once auth users are created) — but resolution runs *after* the
   auth-provisioning pass.
3. **`emergency_contact` format — OPEN.** Free-form (heuristic lossy parse) vs structured. 00064
   created the columns but never back-filled, so there is no reference parser. *Needs a real WAFW
   sample;* `parse_emergency_contact` ships with a manual-override affordance in `map-fields`.
4. **Exact WAFW table names — OPEN.** `dues_payments` was `payment_line_items` (confirmed); whether
   `shelters`/`shelter_assignments`/`payments`/`member_camp_years` are also renamed vs WAFW *needs
   introspection of a real WAFW Supabase project* to finalize the seeded default plan. The live
   introspection (829a) means a wrong seeded name degrades to "operator maps it manually," not a
   hard failure.
5. **v1 scope → core membership domain + junction fan-outs.** The 7 core tables (`profiles`,
   `applications`, `member_camp_years`, `payments`, `dues_payments`, `shelters`,
   `shelter_assignments`) **plus** the column→junction fan-outs: `members.fee_tier_id` →
   `fee_assignments` rows and `members.discount_code_id` → `discounts_applied` rows. Fan-out is a
   distinct mapping kind producing rows in a *different* target table, with a year-derivation rule
   (`COALESCE(year_joined, EXTRACT(YEAR FROM created_at))`). Added to the model + slices below.

## Fan-out mappings (v1, per decision 5)

A fan-out turns a column on the source row into one or more rows in a *different* target table — it
is not a `ColumnMapping` within a single `TableMapping`. Model it as a sibling list on
`TableMapping`:

```ts
type FanoutMapping = {
  sourceColumn: string;                 // members.fee_tier_id, members.discount_code_id
  targetTable: TargetTableName;         // fee_assignments, discounts_applied
  whenNull: "skip";                     // no junction row when the source value is null
  yearFrom: "year_joined_or_created_at"; // COALESCE(year_joined, EXTRACT(YEAR FROM created_at))
  columns: ColumnMapping[];             // how to populate the junction row (incl. org_id constant + FK remap to the new profile)
};
// TableMapping gains: fanouts?: FanoutMapping[]
```

## Risks

- **Branch base:** build PLA-829 on top of the merged PLA-204 work (`e8a5053d`/main) — the
  insertion points (`steps.ts`, `wizard-context.tsx`, `connect-action.ts`) live there.
- **`org_id` stamping** is the biggest delta and easy to under-handle — auto-inject the `constant`
  for *every* target table, don't leave it to the operator. dbAdmin import bypasses RLS; dbRls
  needs org/sub JWT claims injected.
- **1→N splits are lossy** — `split_name_on_first_space` mishandles multi-word first names /
  non-Western order; `parse_emergency_contact` is heuristic. Require a manual-override affordance
  in the `map-fields` UI.
- **`referral_code` uniqueness is global** (across all orgs, via the `profiles_referral_code_key`
  constraint) — the generator must retry-on-conflict against existing PlayaOS rows, not just the
  import batch.
- **Type drift** — name-based mapping won't catch a WAFW column whose type differs (text→enum,
  int→numeric). Diff the captured OpenAPI `type`/`format` against the Drizzle column type to flag
  coercions.

## Proposed implementation slices

- **829a** — Extend step-1 introspection to capture per-column `SourceTableSchema` (parse
  `definitions[table].properties`); add an uncapped full-schema read via the sealed
  `sessionHandle`. (`connect-action.ts` + `migration-types.ts`.)
- **829b** — Define the `MappingPlan` types (incl. `FanoutMapping`) + the seeded WAFW default
  profile (transcribe the `migrate_*` deltas + the `fee_tier_id`/`discount_code_id` fan-outs);
  unit-test against the `schema.ts` NOT-NULL set.
- **829c** — Add the `map-fields` wizard step (STEPS entry, state slice + action, accessors,
  `StepPanel` branch, `MapFieldsPanel` UI with auto-suggest + per-column override + gating).
- **829d** — Named transform + generator library (`split_name_on_first_space`,
  `parse_emergency_contact` with manual-override, `referral_code`, `new_uuid`), the FK-remap
  resolver, and the fan-out year-derivation rule; each a pure, unit-tested function.
- **829e** — Mapping validator + the unmapped/required policy; wire into the dry-run summary and
  `map-fields` gating.
- **829f** (depends on PLA-205/207) — Feed the `MappingPlan` into the dry-run preview and the
  execute loop: provision Supabase auth users for orphan members (reuse `bulkCreateUsers`), then
  the FK-ordered, `org_id`-stamped, chunked, fan-out-aware import.
