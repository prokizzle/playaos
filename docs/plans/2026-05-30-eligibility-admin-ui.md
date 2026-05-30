# Tier Eligibility Engine — Slice 2 Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (TDD per task: failing test → run → implement → pass → commit). Dispatch ONE task per subagent — they stop early on large multi-task prompts.

**Goal of slice 2 (PLA-676):** ship admin UI for the eligibility engine — CRUD pages for commitments + add-ons, per-tier rule builder on `/admin/settings/fees`, and admin self-attestation for member add-ons. No member-facing surfaces (slice 3 owns those).

**Architecture:** New admin pages mirror the existing `/admin/settings/fees` pattern exactly (server-component pages + `"use server"` inline-closure forms calling `withErrorHandling`/`ValidationError`/`requireFinanceContext`/`invalidate.*`). Profile-eligibility-field registry is a small curated module in `packages/portal-data`; the rule builder is a client component reading commitments + add-ons + the profile registry as data sources. Admin self-attestation lives as a new section on `/admin/members/[id]`.

**Tech Stack:** Next.js (portal), `@playa-os/db` (slice 1's `commitments`/`add_ons`/`memberCommitments`/`memberAddOns`/`feeTiers.eligibilityRules`), `@playa-os/portal-data` (`tierEligibilityRule` Zod + `evaluateEligibility`), `@playaos/ui-kit`, Vitest, Biome. Closes PLA-676.

---

## Key facts (trust these — from investigation)

### Existing fees-admin pattern (mirror exactly)

`apps/portal/src/app/admin/settings/fees/page.tsx`:
- Top: `const hasFinance = await hasAdminRole("finance"); if (!hasFinance) redirect("/admin");`
- Then `const { orgId } = await requireOrgContext();`
- Drizzle select scoped to `(year, orgId)`.
- Render: empty-state above + grid of cards per row + inline `<form action={async (fd) => { "use server"; await updateX.bind(null, id)(fd); }}>`. Active toggle + delete in card footer.
- Add-form card at the bottom for `createX(fd)`.

`apps/portal/src/app/admin/settings/fees/actions.ts`:
- `requireFinanceContext()` helper (file-local; mirror as a tiny helper in each new file's actions, OR lift it to `@playa-os/portal-auth` later — slice 2 keeps it file-local to match the existing pattern).
- All actions wrapped in `withErrorHandling(...)`; throw `ValidationError(...)` on bad input.
- DB writes scoped by `(id, orgId)` on the WHERE; delete guards check FK references first.
- Invalidate: `invalidate.settingsX()` + `invalidate.memberPayDues()` after writes.

### Settings hub

`apps/portal/src/app/admin/settings/page.tsx` (~line 170+): flat list of `<Link href="/admin/settings/X">Label</Link>` styled `rounded-lg bg-base-200 p-3 text-sm transition-colors hover:bg-base-300`. Add two entries (Commitments, Add-ons). NOT card-style — match the existing flat-link convention.

### Member detail page

`apps/portal/src/app/admin/members/[id]/page.tsx` — server component. Renders `<AdminProfileEditor member ... />` + `<ProfileEditHistory logs />`. Add a new `<MemberAddOnsAdminPanel memberId orgId />` section between them (or after — implementer judgment).

### Slice 1 exports

- `packages/db/src/schema/schema.ts`: `commitments`, `addOns`, `memberCommitments`, `memberAddOns` tables + `feeTiers.eligibilityRules` column. Composite unique `(id, orgId)` on `commitments`/`addOns`; composite FKs from instances.
- `packages/portal-data/src/contracts/tier-eligibility-rule.ts`: `tierEligibilityRule` Zod schema + `TierEligibilityRule` type + `tierEligibilityRules` array.
- `packages/portal-data/src/services/eligibility.ts`: `evaluateEligibility(rules, ctx)`, `humanReason(rule)` — pure.

### CI parity
- Root `pnpm test`, `tsc --noEmit`, `npx biome check`.
- Portal build (`pnpm --filter @playa-os/portal run build`) required — new client components, Turbopack strictness.

---

## Tasks (dispatch ONE per subagent — they stop early on big prompts)

### Task 1: Commitments CRUD (`/admin/settings/commitments`)

**Files (new):**
- `apps/portal/src/app/admin/settings/commitments/page.tsx`
- `apps/portal/src/app/admin/settings/commitments/actions.ts`
- `apps/portal/src/app/admin/settings/commitments/actions.test.ts`

Mirror the fees page exactly. Per-row card fields: `display_name`, `data_type` (select `integer`|`boolean`), `min_value`/`max_value` (number, optional, integer only), `default_value` (input — text/number/checkbox per data_type; persisted as jsonb), `description` (textarea, optional). Footer: Activate/Deactivate + Delete. Add-form: `name` (slug regex `/^[a-z0-9_]+$/`), `display_name`, `data_type`. Year = current.

Actions:
- `createCommitment(fd)` / `updateCommitment(id, fd)` / `setCommitmentActive(id, isActive)` / `deleteCommitment(id)`.
- Delete guard: refuse with `ValidationError("This commitment has member values — deactivate it instead of deleting.")` if any `member_commitments` row (scoped to orgId) references it.
- All: `requireFinanceContext()` (file-local helper); `invalidate.memberPayDues()` after writes (commitments affect tier eligibility).
- Add `invalidate.settingsCommitments()` (revalidates `/admin/settings/commitments`) to `packages/portal-infra/src/cache/invalidate.ts` + mirror its existing tests.

Commit: `feat(portal): admin CRUD page for commitments`.

### Task 2: Add-ons CRUD (`/admin/settings/add-ons`)

**Files (new):**
- `apps/portal/src/app/admin/settings/add-ons/page.tsx`
- `apps/portal/src/app/admin/settings/add-ons/actions.ts`
- `apps/portal/src/app/admin/settings/add-ons/actions.test.ts`

Mirror Task 1. Card fields: `display_name`, `amount` (nullable when `purchase_method='none'`), `purchase_method` (select), `external_ref` (required when purchase_method != 'none'), `counts_for_tier_eligibility` (checkbox), `description` (textarea, optional).

Actions: `createAddOn`/`updateAddOn`/`setAddOnActive`/`deleteAddOn`. Delete guard: refuse if any `member_add_ons` row (scoped to orgId) references it. `invalidate.settingsAddOns()` + `invalidate.memberPayDues()`.

Commit: `feat(portal): admin CRUD page for add-ons`.

### Task 3: Profile-eligibility-field registry

**File (new):** `packages/portal-data/src/contracts/profile-eligibility-fields.ts` + `.test.ts`.

```ts
export interface ProfileEligibilityField {
  field: string;
  label: string;
  type: "boolean" | "enum";
  enumValues?: ReadonlyArray<{ value: string; label: string }>;
}

export const PROFILE_ELIGIBILITY_FIELDS: ReadonlyArray<ProfileEligibilityField> = [
  {
    field: "transportMode",
    label: "Transport mode",
    type: "enum",
    enumValues: [
      { value: "burner_air", label: "Burner Air" },
      { value: "private_plane", label: "Private plane" },
      { value: "rv", label: "RV" },
      { value: "personal_vehicle", label: "Personal vehicle" },
      { value: "ride_share", label: "Ride share" },
    ],
  },
] as const;
```

Grep `transportMode` for the full enum set across the repo; if uncertain ship with just the air + rv pair and document a TODO. Test: registry exports, has `transportMode`, no dup enum values.

Commit: `feat(portal-data): profile eligibility field registry`.

### Task 4: Per-tier rule builder + integrate into fees page

**Files:**
- New: `apps/portal/src/app/admin/settings/fees/rule-builder.tsx` (`"use client"`) + `.test.tsx`.
- Modify: `apps/portal/src/app/admin/settings/fees/page.tsx` — load commitments + add_ons for org/year, pass to the builder.
- Modify: `apps/portal/src/app/admin/settings/fees/actions.ts` — add `updateTierEligibilityRules(tierId, rulesJson)` action.

**Rule builder** (`"use client"`):

Props:
```ts
interface RuleBuilderProps {
  tierId: string;
  initialRules: TierEligibilityRule[];
  profileFields: ReadonlyArray<ProfileEligibilityField>;
  commitments: Array<{ id: string; name: string; displayName: string; dataType: "integer" | "boolean" }>;
  addOns: Array<{ id: string; name: string; displayName: string }>;
  saveAction: (rulesJson: string) => Promise<{ success: boolean; error?: string }>;
}
```

UI: list of current rules + an "Add rule" form. Each row shows: source dropdown → field/addOn picker → op picker (filtered by source + datatype) → value input. Edit = remove + re-add (V1 simplicity); Save posts full rules array as JSON via the bound `saveAction`. Client-side parse via `tierEligibilityRule.array().safeParse(...)` before action; on error show inline.

Op picker per source:
- `profile` → `eq`/`neq`/`in`/`not_in`. Field dropdown from `profileFields`. Enum field: `in`/`not_in` show multi-select; `eq`/`neq` show single-select.
- `commitment` → `eq`/`neq`/`>=`/`<=`. Number input for integer; checkbox for boolean (only eq/neq allowed for boolean — disable `>=`/`<=`).
- `add_on` → `purchased`/`not_purchased`/`any_purchased`. Add-on single picker, except `any_purchased` = multi.

Hide the entire builder when fewer than 2 fee tiers exist; render an inline note: "Eligibility rules apply when a camp has 2+ tiers."

**Save action** `updateTierEligibilityRules(tierId, rulesJson)`:
- `requireFinanceContext()`.
- Parse `rulesJson` via `tierEligibilityRule.array().safeParse(...)`; `ValidationError(firstIssue)` on failure.
- Reference safety: each `add_on` rule's `addOnId`(s) must exist in this org+year `add_ons`; each `commitment` rule's `field` must match a `commitments.name` in this org+year. Reject otherwise.
- `db.update(feeTiers).set({ eligibilityRules: rules }).where(and(eq(feeTiers.id, tierId), eq(feeTiers.orgId, orgId)))`.
- `invalidate.settingsFees()` + `invalidate.memberPayDues()`.

Tests: builder renders existing rules; "Add rule" form; selecting source filters op options; commitment-boolean disables comparison ops; multi-tier shows builder, single-tier hidden. Action: valid JSON persists; invalid Zod rejects; reference to nonexistent commitment/add_on rejects; orgId-scoped on update.

Commit: `feat(portal): per-tier eligibility rule builder`.

### Task 5: Admin self-attestation for member add-ons

**Files (new):**
- `apps/portal/src/app/admin/members/[id]/member-add-ons-panel.tsx` (server component reading current member_add_ons + listing org's add_ons; renders client controls).
- `apps/portal/src/app/admin/members/[id]/member-add-ons-actions.ts` (`"use server"`) + `.test.ts`.
- Modify: `apps/portal/src/app/admin/members/[id]/page.tsx` — render the new panel.

Panel loads `add_ons` for current org+year and `member_add_ons` for this member+year (joined). For each org add-on, show member's current state (`pending`/`purchased`/`refunded` badge or "—") + admin buttons:
- "Mark purchased" (when status != purchased)
- "Mark refunded" (when status = purchased)

Action `setMemberAddOnAttestation(memberId, addOnId, newStatus)`:
- `requireFinanceContext()` (mirror whatever existing member admin actions use; finance is the safe default).
- Validate add_on belongs to caller's org.
- Upsert `member_add_ons` (by `(member_id, add_on_id, year)` unique): set `status = newStatus`, `source = 'admin_attestation'`, `attested_by = ctx.profileId`, `purchased_at = newStatus === 'purchased' ? now() : preserve`, `refunded_at = newStatus === 'refunded' ? now() : preserve`. All scoped to orgId.
- `invalidate.memberPayDues()` + `revalidatePath` member detail (or use existing `invalidate.adminMemberDetail()` if present; mirror existing member admin actions).

Tests: unauthorized → ValidationError. Cross-org add_on → ValidationError. Mark-purchased on absent row → inserts. Mark-purchased then mark-refunded transitions + sets refunded_at + preserves purchased_at.

Commit: `feat(portal): admin self-attestation for member add-ons`.

### Task 6: Settings hub links

**File:** `apps/portal/src/app/admin/settings/page.tsx`.

Add two `<Link>` entries matching the flat-link style around line 170+:
- "Commitments" → `/admin/settings/commitments`
- "Add-ons" → `/admin/settings/add-ons`

Place near "Dues Tiers". No test (static JSX).

Commit: `feat(portal): hub links for commitments + add-ons settings`.

### Task 7: Verification gate

- Lint: `npx biome check apps/portal/src packages/portal-data packages/portal-infra`.
- Tests (root vitest, CI parity): `pnpm exec vitest run apps/portal/src/app/admin/settings/commitments apps/portal/src/app/admin/settings/add-ons apps/portal/src/app/admin/settings/fees apps/portal/src/app/admin/members packages/portal-data/src/contracts packages/portal-infra/src/cache`.
- Typecheck: `pnpm build:packages && pnpm --filter @playa-os/portal exec tsc --noEmit && pnpm --filter @playa-os/portal-data exec tsc --noEmit`.
- **Portal build (required):** `pnpm --filter @playa-os/portal run build`.
- Commit any biome auto-format fix.

## Self-review

- Camp admin can define commitments + add-ons + per-tier rules: T1+T2+T4.
- AI agent can configure via API: server actions accept jsonb + validate via Zod → hittable as long as the agent has finance role.
- Single-tier camps: rule builder hidden (T4).
- Admin self-attestation: T5.
- Hub discoverable: T6.
- No member-facing UI: slice 3 owns that.
- Hardcoded `"supporter"` slug + `AIR_TRANSPORT_MODES` const NOT removed yet — slice 3 lands the replacement, slice 3 PR deletes the old.
