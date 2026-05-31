# Tier Eligibility Engine — Slice 3 Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: superpowers:subagent-driven-development (TDD per task: failing test → run → implement → pass → commit). Dispatch ONE task per subagent.

**Goal of slice 3 (PLA-677):** ship the member-facing UI for the eligibility engine — `CommitmentsForm` (reusable), a dedicated `/member/commitments` page, pay-dues tier filtering with per-tier disabled-with-reason, and replace the hardcoded `"supporter"` slug + `AIR_TRANSPORT_MODES` with the rule engine.

**Architecture:** All in `apps/portal`. Slice 1 + 2 already on `main` (rule engine + admin defs/rules). Slice 3 consumes them on the member side: pay-dues now loads commitments + add-ons + evaluates each tier's rules against the member's context (profile + commitments + purchased add-ons) and renders disabled-with-reason for blocked tiers. `humanReason` is wrapped with a display-name resolver before strings reach members.

**Tech Stack:** Next.js (portal), `@playa-os/db`, `@playa-os/portal-data` (slice 1 contracts + services), `@playaos/ui-kit`, Vitest, Biome. Closes PLA-677.

---

## Deferred from this slice (file Linear follow-ups)

1. **Registration form integration** (apply wizard Step 4 in `src/app/(app)/(public)/apply/`) — touches the root marketing app + requires Zod schema additions in `@playaos/api-client`. **Separate slice** (file PLA-XXX). Slice 3 ships pay-dues + dedicated page + member nav.
2. **Root `src/` duplicates cleanup** (`src/lib/content/camp-info.ts`, `src/lib/dues-tiers.ts`, `src/app/api/member/dues/route.ts`) — orphan tree from portal extraction.
3. **tRPC `dues.saveDuesTier` divergent re-impl** (`services/api/src/trpc/routers/dues.ts:12-28`) — unused by any caller in this repo.

---

## Key facts

- Pay-dues page loads `duesTiers` but does **not** pass them to `PayDuesClient` — current production renders an EMPTY tier list (slice 1 removed the static fallback). Slice 3 wires the missing prop.
- `saveDuesTier` still uses transport-only floor (`isTierAllowedForTransport`). Replace with `evaluateEligibility` against full ctx.
- Tier selector has `minTier`/`minTierReason` (positional disable). Replace with per-tier `blockedTiers` prop carrying reasons.
- `humanReason` (slice 1) returns raw UUIDs/slugs. Slice 3 adds `enrichHumanReason(rule, { commitments, addOns })` that swaps for `displayName`.
- Registration apply wizard lives in **root** `src/app/(app)/(public)/apply/` (NOT apps/portal). Step 4 is the natural commitments home but deferred per scope above.
- Member nav (`apps/portal/src/components/member-nav.tsx`) — static `navSections`; add Commitments to the "Camp" section.

---

## Tasks (dispatch ONE per subagent)

### Task 1: `CommitmentsForm` shared component + member actions

**Files (new):**
- `apps/portal/src/components/commitments/commitments-form.tsx` (`"use client"`).
- `apps/portal/src/components/commitments/commitments-form.test.tsx` (jsdom).
- `apps/portal/src/app/member/commitments/actions.ts` (`"use server"`).
- `apps/portal/src/app/member/commitments/actions.test.ts`.

**`CommitmentsForm` props:**
```ts
interface CommitmentDef {
  id: string; name: string; displayName: string; description: string | null;
  dataType: "integer" | "boolean";
  minValue: number | null; maxValue: number | null;
}
interface CommitmentsFormProps {
  commitments: CommitmentDef[];
  initialValues: Record<string, number | boolean>; // commitmentId → value
  saveAction: (values: Record<string, number | boolean>) => Promise<{ success: boolean; error?: string }>;
  onSaved?: () => void;
  variant?: "card" | "inline"; // inline omits Card wrapper
}
```

UI: one field per commitment (number input for integer w/ min/max attrs; checkbox for boolean), Save button (full snapshot), inline error, `useTransition` pending state. Variant `inline` skips Card wrapper for embedding.

**`saveMemberCommitments(values)` action:**
- `requireOrgContext()` → orgId + userId. `year = new Date().getFullYear()` (// TODO PLA-681).
- For each [commitmentId, value]: lookup `commitments` row by `(id, orgId, isActive=true)`; reject if missing. Validate value matches dataType; reject if out of min/max.
- `db.transaction(...)`: per value `db.insert(memberCommitments).onConflictDoUpdate({ target: [memberId, commitmentId, year], set: { value, updatedAt: now } })`.
- `invalidate.memberPayDues()` + new helper `invalidate.memberCommitments()` (revalidates `/member/commitments`).
- Return `{ success: true }` / `{ success: false, error }`.

Also add server helper `getMemberCommitmentValues(orgId, userId, year): Promise<Record<string, number | boolean>>` — used by both pay-dues + dedicated page.

Tests: jsdom for the form (renders, validates, saves snapshot, pending state, error). Actions test: insert + update, unknown commitmentId, out-of-range, type mismatch, orgId scoping.

Commit: `feat(portal): CommitmentsForm + saveMemberCommitments action`.

### Task 2: Dedicated `/member/commitments` page

**Files (new):**
- `apps/portal/src/app/member/commitments/page.tsx`.

Server component. `requireOrgContext()`. Load active commitments (org+year) + `getMemberCommitmentValues`. Render `<CommitmentsForm commitments={defs} initialValues={values} saveAction={saveMemberCommitments} variant="card" />` plus header. Empty state when zero defs.

Commit: `feat(portal): member commitments dedicated settings page`.

### Task 3: Pay-dues integration

**Files:**
- Modify `apps/portal/src/app/member/pay-dues/page.tsx`.
- Modify `apps/portal/src/app/member/pay-dues/pay-dues-client.tsx`.
- Modify `apps/portal/src/app/member/pay-dues/actions.ts` + test.

**Page:** stop importing `getMinimumTierForTransport`. Parallel queries add: active `commitments`/`addOns` (org+year), member's `memberCommitments` values, set of `memberAddOns.id` where `status='purchased'` for member+year. Build `EligibilityContext = { profile: {...profileRow, transportMode}, commitments: memberCommitmentValues, addOns: new Set(purchasedAddOnIds) }`. For each tier, `evaluateEligibility(tier.eligibilityRules, ctx)`; build `blockedTiers: Record<string, { reasons: string[] }>` via `enrichHumanReason(rule, { commitments: commitmentDefs, addOns: addOnDefs })`. Pass `tiers={duesTiers}` (THE BUG FIX) + `blockedTiers` + `commitments` + `commitmentValues` + `saveCommitmentsAction` to `PayDuesClient`.

**PayDuesClient:** new props (`tiers`, `blockedTiers`, `commitments`, `commitmentValues`, `saveCommitmentsAction`). Render `<CommitmentsForm variant="inline" ... />` above the tier picker. Pass `tiers` + `blockedTiers` to `DuesTierSelector`. Drop `minTier`/`minTierReason`. Hide commitments block when `commitments.length === 0`.

**`saveDuesTier(tier)`:** load tier row (need `eligibilityRules`); build ctx; `evaluateEligibility`; if not eligible return `{ error: blockingRules.map(b => b.reason).join('; ') }`. Keep tier-in-list check. Drop `isTierAllowedForTransport`.

Tests update accordingly.

Commit: `feat(portal): pay-dues — eligibility-driven tier filtering + inline commitments form`.

### Task 4: Tier selector — per-tier disabled-with-reason

**Files:** `apps/portal/src/components/payments/dues-tier-selector.tsx` + test.

Replace `minTier`/`minTierReason` props with `blockedTiers?: Record<DuesTier, { reasons: string[] }>`. Per-tier disable if entry exists (or global `disabled`). Render reason text/badge under disabled tier names; accessible `aria-disabled` + `title`. Eligible tiers unchanged visually.

Tests: no blockedTiers = normal; entry = disabled + reason rendered; multiple reasons = multiple lines; `disabled` still works globally.

Commit: `feat(portal): tier selector — per-tier disabled-with-reason`.

### Task 5: `enrichHumanReason` helper

**Files:**
- Modify `packages/portal-data/src/services/eligibility.ts` (export new fn).
- Modify `packages/portal-data/src/services/eligibility.test.ts`.

```ts
export function enrichHumanReason(rule: TierEligibilityRule, ctx: {
  commitments: Array<{ name: string; displayName: string }>;
  addOns: Array<{ id: string; displayName: string }>;
}): string
```
- profile rule: delegate to `humanReason` (unchanged).
- commitment rule: lookup by `name`, swap displayName; fallback to slug.
- add_on purchased/not_purchased: lookup by id; fallback to id.
- add_on any_purchased: per-id lookup; join with comma.

Tests: each shape — matched def, missing def fallback, mixed list for any_purchased.

Commit: `feat(portal-data): enrichHumanReason with display names`.

### Task 6: Remove hardcoded `"supporter"` slug

**Files:**
- Modify `apps/portal/src/lib/content/camp-info.ts` — remove `AIR_TRANSPORT_MODES`, `getMinimumTierForTransport`, `isTierAllowedForTransport`.
- Modify `apps/portal/src/lib/content/camp-info.test.ts` — drop related assertions.
- Modify `apps/portal/src/app/api/member/dues/route.ts` — replace `isTierAllowedForTransport` with `evaluateEligibility` (same pattern as `saveDuesTier`).
- Other consumers: grep `getMinimumTierForTransport`/`isTierAllowedForTransport` across `apps/portal` and fix each.

DO NOT touch root `src/...` or `services/api/...` (deferred — separate cleanup PRs).

Tests: update / drop the related ones; add API-route eligibility wiring test.

Commit: `refactor(portal): remove hardcoded supporter slug + AIR_TRANSPORT_MODES`.

### Task 7: Member nav

**File:** `apps/portal/src/components/member-nav.tsx`. Add Commitments entry to "Camp" section. No test (static config).

Commit: `feat(portal): member nav link for Commitments`.

### Task 8: Verification gate

- Lint: `npx biome check apps/portal/src packages/portal-data packages/portal-infra`.
- Tests: `pnpm exec vitest run apps/portal/src/app/member apps/portal/src/components/payments apps/portal/src/components/commitments apps/portal/src/lib/content packages/portal-data/src/services packages/portal-infra/src/cache`.
- Typecheck: `pnpm build:packages && pnpm --filter @playa-os/portal exec tsc --noEmit && pnpm --filter @playa-os/portal-data exec tsc --noEmit`.
- **Portal build (required):** `pnpm --filter @playa-os/portal run build`.

## Self-review

- `CommitmentsForm` shared across pay-dues (inline) + dedicated `/member/commitments`: T1 + T2 + T3.
- Pay-dues tier filter via `evaluateEligibility`: T3 + T5.
- Disabled-with-reason: T4.
- Hardcoded `"supporter"` + `AIR_TRANSPORT_MODES` removed (portal only): T6.
- Member nav discoverable: T7.
- Registration form / root cleanup / tRPC re-impl: DEFERRED with Linear follow-ups.
