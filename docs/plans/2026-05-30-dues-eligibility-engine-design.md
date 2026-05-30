# Tier Eligibility + Add-Ons + Commitments Engine — Design + Slice 1 Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development for the slice-1 build (TDD per task: failing test → run → implement → pass → commit).

**Goal of the epic (PLA-674):** replace the hardcoded `requires_air_transport("supporter")` slug + closed `DUES_TIER_KEYS` enum with a fully camp-configurable tier-eligibility model. Camp admins (or an AI agent configuring via the API) can express any real-world tier policy without code changes.

**Goal of this PR (slice 1 / PLA-675):** ship the **schema + pure rule-evaluation library**. No UI, no behavior change. Existing camps default to empty rules → tier picking works exactly as it does today. Slices 2–5 build on this foundation.

---

## Design (the whole epic)

### Three primitives

| Primitive | Defs table (per-org) | Instances table (per-member) | Notes |
|---|---|---|---|
| Fee Tier | `fee_tiers` (existing) — gains `eligibility_rules jsonb` | n/a (tier selection lives on `profiles.selected_dues_tier`) | Rules array gates which tiers a member can pick |
| Commitment | `commitments` (NEW) | `member_commitments` (NEW) | Admin-defined attributes (shifts_committed_count, build_week_days, etc.). `data_type ∈ {integer, boolean}` |
| Add-on | `add_ons` (NEW) | `member_add_ons` (NEW) | Purchasable line items. `purchase_method ∈ {givebutter, crowded, none}`. Webhook populates instances. Admin may self-attest |

### Eligibility rule shape

Per tier, a JSON array; flat AND for V1 (all rules must pass). Each rule:

```ts
type Rule =
  | { source: "profile";    field: string; op: ProfileOp; value: unknown }
  | { source: "commitment"; field: string; op: ComparisonOp; value: number | boolean }
  | { source: "add_on";     addOnId: string; op: "purchased" | "not_purchased" }
  | { source: "add_on";     addOnIds: string[]; op: "any_purchased" };

type ProfileOp = "eq" | "neq" | "in" | "not_in";
type ComparisonOp = "eq" | "neq" | ">=" | "<=";
```

**V1 ops:** `eq`, `neq`, `in`, `not_in`, `>=`, `<=`, `purchased`, `not_purchased`, `any_purchased`. **Deferred (V2):** nested `{any: [...], all: [...]}` for OR/AND trees. The JSON shape extends to nested groups without breaking V1 rules.

### Rule-evaluation library (pure)

```ts
interface EligibilityContext {
  profile: Record<string, unknown>;           // member profile + memberCampYears merged
  commitments: Record<string, number | boolean>; // commitment_name → value
  addOns: Set<string>;                        // add_on_ids the member owns (status = purchased)
}

interface EligibilityResult {
  eligible: boolean;
  blockingRules: Array<{ rule: Rule; reason: string }>;
}

function evaluateEligibility(rules: Rule[], ctx: EligibilityContext): EligibilityResult;
```

Pure (no DB); the caller assembles `ctx` from queries. Returns blocking rules so the UI can render disabled-with-reason.

### Member-flow architecture

1. **Registration:** member enters commitments (capacity input for admin).
2. **Pay-dues:** member sees tier list with each tier evaluated against their `ctx`; ineligible tiers shown disabled with the human-readable rule. Member can edit commitments in-place to unlock tiers (live re-eval).
3. **Pay:** server action re-validates eligibility on submit (defense-in-depth).
4. **Add-ons:** purchased separately via Givebutter (slice 4) or Crowded (slice 5); webhook updates `member_add_ons` and the next pay-dues render reflects new eligibility. Admin may self-attest via the member detail page.
5. **Dedicated commitments page** (`/member/commitments`): opt in anytime.

### Policy decisions locked

- Blocked tiers **shown disabled-with-reason** (transparency beats post-hoc anger).
- Commitment reductions that invalidate a paid tier: **warn-but-allow + log** (slice 3); enforcement = follow-up.
- Single-tier camps: rule UI hidden (no tier choice = nothing to gate).
- Admin self-attestation supported (paid-by-check, comp'd) — slice 2.
- Existing camps: `eligibility_rules` defaults `[]` → no restrictions. Hardcoded `"supporter"` slug + `AIR_TRANSPORT_MODES` const removed only **after** admin migration tooling lands (or per-camp manual data seed).

### Slices

| Slice | Issue | Scope |
|---|---|---|
| 1 (this PR) | PLA-675 | Schema + rule-eval lib. No UI, no behavior change. |
| 2 | PLA-676 | Admin UI: commitments/add-ons CRUD, per-tier rule builder, admin self-attestation. |
| 3 | PLA-677 | Member UI: `CommitmentsForm` (3 surfaces), pay-dues tier filter + disabled-with-reason. |
| 4 | PLA-678 | Givebutter webhook → `member_add_ons.purchased`. **Webhook handler MUST use UPSERT on `(member_id, add_on_id, year)` to be idempotent against re-delivery. Re-processing the same transaction must be a no-op.** |
| 5 (backlog) | PLA-679 | Crowded line-item purchase verification. |

---

## Slice 1 plan (this PR)

**Architecture:** new tables live in `packages/db/src/schema/schema.ts`. Migrations created via `supabase migration new`. Rule-evaluation lib lives in `packages/portal-data/src/services/eligibility.ts` (matches sibling `fee-calculator.ts`). Zod schemas for rule shape colocated with the lib. All tenant-scoped — RLS by `current_org_id()` to match every other per-org table.

**Tech Stack:** Drizzle (`@playa-os/db`), Zod, Vitest, Biome, Supabase migrations.

---

### Key facts (trust these — verify against the cited files)

- **Existing `fee_tiers` table** (`packages/db/src/schema/schema.ts:1847-1877`): `id/name/displayName/amount/year/isActive/guideline/description/createdAt/updatedAt/orgId`. Unique `(name, year, orgId)`. RLS `current_org_id()`. Add `eligibility_rules jsonb NOT NULL DEFAULT '[]'::jsonb`.
- **Bucket-style migration precedent:** sibling per-org tables show the pattern (`fee_tiers`, `pricing_windows`). Use the same shape: `uuid PK defaultRandom`, `orgId uuid NOT NULL FK organizations.id`, `createdAt/updatedAt timestamptz default now()`, indexes on `org_id` and other hot columns, RLS select policy `using (org_id = current_org_id())`.
- **`@playa-os/db/schema`** barrel re-exports all tables. Add new tables to the barrel.
- **Drizzle `db:pull` post-fixes** (per CLAUDE.md): after `supabase db push` + `pnpm db:pull`, apply the project's standard post-fix list (`.default(')` → `.default('')`, OID `unknown()` → `integer()`, pgView orgId columns, `citext()` import, etc.). Verify nothing else regenerates differently.
- **`packages/portal-data`** is the canonical home for shared business-logic services that consume Drizzle (`services/fee-calculator.ts`, `services/dues-tiers.ts`-like). New eligibility lib goes here.
- **Tests** for `portal-data` services run under root vitest. Pattern: pure functions tested with synthetic `ctx`; DB-coupled functions tested with mocked `db.query.*`.
- **CI parity:** root `pnpm test`, `tsc --noEmit`, `npx biome check`. The portal build is NOT required for a schema-only PR but the consumers' `tsc` is.

---

### Task 1: Schema — new tables + `fee_tiers.eligibility_rules`

**Files:**
- New migration: `supabase/migrations/<YYYYMMDDHHMMSS>_pla_675_eligibility_engine.sql`.
- Modify `packages/db/src/schema/schema.ts` (add new tables; add `eligibilityRules` column to `feeTiers`).
- Update barrel `packages/db/src/schema/index.ts` (or whatever exports tables) to include new tables.

**Migration SQL (single file):**

```sql
-- 1. fee_tiers.eligibility_rules
alter table fee_tiers
  add column if not exists eligibility_rules jsonb not null default '[]'::jsonb;

-- 2. commitments (per-org definitions)
create table if not exists commitments (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations(id) on delete cascade,
  name text not null,
  display_name text not null,
  description text,
  data_type text not null check (data_type in ('integer', 'boolean')),
  min_value integer,
  max_value integer,
  default_value jsonb,
  year integer not null,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (org_id, name, year)
);
create index commitments_org_year_idx on commitments (org_id, year);

alter table commitments enable row level security;
create policy commitments_select_org on commitments
  for select using (org_id = public.current_org_id());

-- 3. member_commitments
create table if not exists member_commitments (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations(id) on delete cascade,
  member_id uuid not null references profiles(id) on delete cascade,
  commitment_id uuid not null references commitments(id) on delete cascade,
  value jsonb not null,
  year integer not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (member_id, commitment_id, year)
);
create index member_commitments_member_idx on member_commitments (member_id, year);
create index member_commitments_org_idx on member_commitments (org_id, year);

alter table member_commitments enable row level security;
create policy member_commitments_select_org on member_commitments
  for select using (org_id = public.current_org_id());

-- 4. add_ons
create table if not exists add_ons (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations(id) on delete cascade,
  name text not null,
  display_name text not null,
  description text,
  amount numeric(10,2),
  purchase_method text not null check (purchase_method in ('givebutter', 'crowded', 'none')),
  external_ref text,
  counts_for_tier_eligibility boolean not null default false,
  year integer not null,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (org_id, name, year)
);
create index add_ons_org_year_idx on add_ons (org_id, year);

alter table add_ons enable row level security;
create policy add_ons_select_org on add_ons
  for select using (org_id = public.current_org_id());

-- 5. member_add_ons
create table if not exists member_add_ons (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations(id) on delete cascade,
  member_id uuid not null references profiles(id) on delete cascade,
  add_on_id uuid not null references add_ons(id) on delete cascade,
  status text not null check (status in ('pending', 'purchased', 'refunded')),
  purchased_at timestamptz,
  refunded_at timestamptz,
  external_transaction_ref text,
  source text not null check (source in ('webhook', 'admin_attestation')),
  attested_by uuid references profiles(id),
  year integer not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (member_id, add_on_id, year)
);
create index member_add_ons_member_idx on member_add_ons (member_id, year);
create index member_add_ons_addon_idx on member_add_ons (add_on_id, status);
create index member_add_ons_org_idx on member_add_ons (org_id, year);

alter table member_add_ons enable row level security;
create policy member_add_ons_select_org on member_add_ons
  for select using (org_id = public.current_org_id());
```

After migration:
1. `supabase db push` (or rely on the Supabase GitHub integration on merge).
2. `pnpm db:pull` to regenerate Drizzle schema.
3. Apply the standard post-pull fixes (see CLAUDE.md `db:pull` notes).
4. Confirm `feeTiers.eligibilityRules` is typed `jsonb` (Drizzle: `jsonb('eligibility_rules').notNull().default([])` if drizzle-kit needs hand-help — read the regenerated file).
5. Confirm new tables are exported from the schema barrel.

Tests:
- Small assertion in `packages/db/src/__tests__/eligibility-schema.test.ts` (new or extend an existing schema-shape test) confirming `feeTiers.eligibilityRules` is present and the new tables' types are exported.

Commit: `feat(db): add commitments, add_ons, member_commitments, member_add_ons; fee_tiers.eligibility_rules`.

### Task 2: Zod rule schema

**Files:**
- New: `packages/portal-data/src/contracts/tier-eligibility-rule.ts`
- Test: `packages/portal-data/src/contracts/tier-eligibility-rule.test.ts`

Define and export:

```ts
import { z } from "zod";

export const PROFILE_OPS = ["eq", "neq", "in", "not_in"] as const;
export const COMPARISON_OPS = ["eq", "neq", ">=", "<="] as const;

const profileRule = z.object({
  source: z.literal("profile"),
  field: z.string().min(1),
  op: z.enum(PROFILE_OPS),
  value: z.unknown(),
});

const commitmentRule = z.object({
  source: z.literal("commitment"),
  field: z.string().min(1),
  op: z.enum(COMPARISON_OPS),
  value: z.union([z.number(), z.boolean()]),
});

const addOnPurchaseRule = z.object({
  source: z.literal("add_on"),
  addOnId: z.string().uuid(),
  op: z.enum(["purchased", "not_purchased"]),
});

const addOnAnyPurchasedRule = z.object({
  source: z.literal("add_on"),
  addOnIds: z.array(z.string().uuid()).min(1),
  op: z.literal("any_purchased"),
});

export const tierEligibilityRule = z.union([
  profileRule,
  commitmentRule,
  addOnPurchaseRule,
  addOnAnyPurchasedRule,
]);

export type TierEligibilityRule = z.infer<typeof tierEligibilityRule>;
export const tierEligibilityRules = z.array(tierEligibilityRule);
export type TierEligibilityRules = z.infer<typeof tierEligibilityRules>;
```

Tests: round-trip valid rules of each shape; reject rules with unknown `source`, wrong op for source, missing fields. Cover the V1 ops grid.

Commit: `feat(portal-data): zod schema for tier-eligibility rules`.

### Task 3: Pure rule-evaluation lib

**Files:**
- New: `packages/portal-data/src/services/eligibility.ts`
- Test: `packages/portal-data/src/services/eligibility.test.ts`

```ts
import type { TierEligibilityRule } from "../contracts/tier-eligibility-rule";

export interface EligibilityContext {
  profile: Record<string, unknown>;
  commitments: Record<string, number | boolean>;
  addOns: Set<string>;
}

export interface BlockingRule {
  rule: TierEligibilityRule;
  reason: string;
}

export interface EligibilityResult {
  eligible: boolean;
  blockingRules: BlockingRule[];
}

export function evaluateEligibility(rules: TierEligibilityRule[], ctx: EligibilityContext): EligibilityResult;
```

Implement:
- `evaluateRule(rule, ctx): boolean` — switch on `source` + `op`. For `profile.eq`/`neq`/`in`/`not_in`: read `ctx.profile[field]`, compare. For `commitment.<op>`: read `ctx.commitments[field]`, coerce to number or boolean, compare. For `add_on.purchased`/`not_purchased`: check `ctx.addOns.has(rule.addOnId)`. For `add_on.any_purchased`: any of `rule.addOnIds` in `ctx.addOns`.
- `humanReason(rule): string` — best-effort English. Examples: `"Requires shifts_committed_count >= 6"`, `"Not available for travel mode in [burner_air, private_plane]"`, `"Requires add-on <addOnId>"`. (Slice 3 enriches with display names.)
- Missing keys: rules referencing absent fields → **fail closed**. Document this in JSDoc.
- No async, no DB; pure function.

Tests (TDD): full ops grid + edge cases:
- profile.eq pass + fail; neq; in pass/fail; not_in pass/fail; missing field → fail.
- commitment: each comparison op, integer + boolean, missing → fail.
- add_on: purchased + not_purchased + any_purchased (one match, no match, missing).
- empty rules → `eligible: true`.
- multiple rules: all pass → eligible; one fails → not eligible; multiple fail → all listed.

Commit: `feat(portal-data): pure tier-eligibility rule evaluator`.

### Task 4: Verification gate

- Lint: `npx biome check packages/db packages/portal-data` → 0 errors.
- Tests (CI parity): `pnpm exec vitest run packages/db packages/portal-data` (or just touched files).
- Typecheck: `pnpm build:packages && pnpm --filter @playa-os/db exec tsc --noEmit && pnpm --filter @playa-os/portal-data exec tsc --noEmit && pnpm --filter @playa-os/portal exec tsc --noEmit`.
- Migration smoke: applying it on a fresh local DB succeeds (Supabase auto-applies on merge to prod).
- Existing consumers (`getDuesTiers`, etc.) unchanged — `tsc` confirms the new `eligibilityRules` column doesn't break anything.

### Out of scope (later slices)

- Admin UI (slice 2 / PLA-676).
- Member UI (slice 3 / PLA-677).
- Givebutter webhook integration (slice 4 / PLA-678).
- Crowded integration (slice 5 / PLA-679 — backlog).
- Removing hardcoded `"supporter"` slug + `AIR_TRANSPORT_MODES` const (slice 3).

## Self-review (slice 1)

- New schema lands; rule shape + evaluator are pure and reusable; existing camps continue to function (default `[]` rules); no UI/behavior change to thrash on. Schema is the foundation slices 2–5 build on.
