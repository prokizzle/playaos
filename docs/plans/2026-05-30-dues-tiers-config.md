# Portal dues tiers — remove hardcoded fallback + admin polish Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (TDD per task: failing test → run → implement → pass → commit).

**Goal:** Make per-camp dues tiers truly configurable in the portal admin (PLA-673). Today, unseeded camps see synthetic WAFW numbers (995/1747/2747/3747) because `getDuesTiers` falls back to a hardcoded `DUES_TIERS` constant. Remove the fallback, polish the admin UI (rename "RV Fees" → "Dues Tiers", add delete + isActive, empty state), and derive member-facing copy (scholarship minimum) from the camp's actual tiers.

**Architecture:** All in `apps/portal`. The per-org `fee_tiers` table already exists. `getDuesTiers(year, orgId)` already reads from DB; we strip its static fallback and update the two consumers (`dues-tier-selector`, `pay-dues/page`) to handle empty-tier camps gracefully. The admin page at `apps/portal/src/app/admin/settings/fees` gains delete + isActive toggle actions and renders correct branding (page title, hub-link label). Route stays at `/admin/settings/fees` (internal only) — page title becomes "Dues Tiers" and the settings-hub card relabels. No schema changes.

**Tech Stack:** Next.js (portal), `@playa-os/db` (Drizzle, `feeTiers` table), `@playaos/ui-kit`, Vitest, Biome. Closes PLA-673.

---

## Key facts (trust these — from investigation)

- **`fee_tiers` table** (`packages/db/src/schema/schema.ts:1847-1877`): per-`(orgId, year)`, columns `name/displayName/amount(numeric 10,2)/year/isActive/guideline/description/createdAt/updatedAt/orgId`, unique `(name, year, orgId)`, RLS by `current_org_id()`. Already has everything we need.
- **`getDuesTiers(year, orgId)`** (`apps/portal/src/lib/dues-tiers.ts:19-41`): reads DB, **filters out** `RV_TIER_NAMES = ["rv_30amp", "rv_50amp"]`, **falls back** to `[...DUES_TIERS]` when filtered list is empty. The fallback is what we're killing.
- **Static fallback constants** (`apps/portal/src/lib/content/camp-info.ts:129-179`): `DUES_TIERS` array (4 hardcoded amounts) + `DUES_INFO = { minAmount: 995, maxAmount: 3747, scholarshipNote: "If $995 is out of reach…", … }`.
- **Consumers of the static constants:**
  - `apps/portal/src/components/payments/dues-tier-selector.tsx:7,27` — `tiers ?? DUES_TIERS` default.
  - `apps/portal/src/app/member/pay-dues/page.tsx:36,145` — `DUES_INFO.minAmount` in scholarship copy.
  - `apps/portal/src/lib/content/camp-info.test.ts:89,105` — tests.
  - **Root `src/lib/content/camp-info.ts` + `src/lib/dues-tiers.ts` + `src/app/api/member/dues/route.ts`** — duplicates from the portal extraction (root `(portal)` tree is gone); only analytics files in root reference content. Don't touch the root copies in this PR unless explicitly dead.
- **Admin page** (`apps/portal/src/app/admin/settings/fees/page.tsx`): 185-line raw `<form action={...}>` page, title `<h1>RV Fees</h1>` (misleading), filters OUT RV tiers (so it's actually the non-RV dues tiers). Server actions in `apps/portal/src/app/admin/settings/fees/actions.ts:11-62`: `updateFeeTier(id, formData)` + `createFeeTier(formData)`. No delete; no isActive toggle.
- **Hub link** (`apps/portal/src/app/admin/settings/page.tsx:182-186`): card labeled "RV Fees" → `/admin/settings/fees`.
- **Embed SDK + webhook fee calculator** already use DB strictly (no fallback). Don't touch.
- **`getMinimumTierForTransport()`** (`apps/portal/src/lib/content/camp-info.ts:244-249`) hardcodes `return "supporter"` — Phase 2 concern. Leave the function; document the gap in the PR body.

---

## Task 1: Backend — remove the hardcoded fallback + add delete/active actions

**Files:**
- Modify `apps/portal/src/lib/dues-tiers.ts`.
- Modify `apps/portal/src/app/admin/settings/fees/actions.ts`.

### 1a. Drop the static fallback
- In `getDuesTiers`, remove the `if (!filtered.length) return [...DUES_TIERS];` branch. Return `filtered.map(...)` directly; empty array when the camp has no tiers. Remove the `DUES_TIERS` import.
- Keep `RV_TIER_NAMES` filter unchanged.

### 1b. Add `deleteFeeTier` + `setFeeTierActive` server actions
In `actions.ts`, mirror the existing `updateFeeTier`/`createFeeTier` gating exactly (read the file first):
```ts
export async function deleteFeeTier(id: string): Promise<{ success: boolean; error?: string }> {
  // same auth gate as updateFeeTier (requireOrgContext + hasAdminRole("finance"))
  // const rows = await db.delete(feeTiers).where(and(eq(feeTiers.id, id), eq(feeTiers.orgId, orgId))).returning({ id });
  // if (!rows.length) return { success: false, error: "Tier not found." };
  // revalidatePath('/admin/settings/fees'); return { success: true };
}

export async function setFeeTierActive(id: string, isActive: boolean): Promise<{ success: boolean; error?: string }> {
  // Same gating; db.update(feeTiers).set({ isActive, updatedAt: ... }).where(and(... orgId)).returning({ id })
}
```
Always scope by `orgId` on the WHERE — never bare `id` alone. Use the file's existing `invalidate.*` / `revalidatePath` pattern (read the file).

### Tests (`apps/portal/src/lib/dues-tiers.test.ts` if exists, else create)
- `getDuesTiers` returns `[]` when DB has no non-RV rows (mock `db.query.feeTiers.findMany` → `[]` → returns `[]`; no fallback amounts present in the result).
- `getDuesTiers` returns the DB rows when present.
- `actions.test.ts` (or new): `deleteFeeTier` and `setFeeTierActive` — happy path + unauthorized + wrong-org (id from another org → no rows returned, error result). Mock auth per the portal test pattern.

- Commit: `feat(portal): per-org dues tiers — drop hardcoded fallback + delete/active actions`.

## Task 2: Admin UI polish — rename, delete, isActive, empty state

**Files:**
- Modify `apps/portal/src/app/admin/settings/fees/page.tsx`.
- Modify `apps/portal/src/app/admin/settings/page.tsx` (hub-card label).

### 2a. Hub card relabel
In `apps/portal/src/app/admin/settings/page.tsx` around the "RV Fees" card (~lines 182-186): rename label to **"Dues Tiers"** and description to "Define your camp's dues tiers (name, amount, description)." Keep URL `/admin/settings/fees`.

### 2b. Page title + empty state + actions
In `apps/portal/src/app/admin/settings/fees/page.tsx`:
- Change `<h1>RV Fees</h1>` → `<h1>Dues Tiers</h1>` (match the file's existing heading style; use `PageHeader` from `@playaos/ui-kit` only if other admin pages here already do).
- When the filtered list of non-RV tiers is empty: render an empty state ("No dues tiers yet — add your first below.") above the existing "Add tier" form, instead of silently rendering only the "Add" form.
- For each tier card, add:
  - A **Delete** form (`<form action={deleteFeeTier.bind(null, tier.id)}><Button type="submit" variant="error" size="sm" aria-label={`Delete ${tier.display_name}`}>Delete</Button></form>`). v1: no confirmation modal — the action is recoverable by re-creating.
  - An **Active** toggle (`<form action={setFeeTierActive.bind(null, tier.id, !tier.isActive)}><Button type="submit" variant="ghost" size="sm">{tier.isActive ? "Deactivate" : "Activate"}</Button></form>`).
  - Surface `tier.isActive` (a small "Inactive" badge or muted card when false).
- Show ALL non-RV tiers on the admin page (active + inactive) so admins can toggle — the existing query already orders by `asc(feeTiers.amount)`. The member-facing `getDuesTiers` already filters `isActive: true`.

Skip jsdom rendering tests for the server-component page; verify via portal build + action tests in T1.

- Commit: `feat(portal): admin dues-tiers UI — rename, delete + active toggle, empty state`.

## Task 3: Member-facing — derive scholarship copy from DB; handle empty tiers

**Files:**
- Modify `apps/portal/src/app/member/pay-dues/page.tsx`.
- Modify `apps/portal/src/components/payments/dues-tier-selector.tsx`.

### 3a. pay-dues page
- Drop `DUES_INFO.minAmount` (line 36 / line 145 area). Compute dynamically:
  ```ts
  const minAmount = duesTiers.length ? Math.min(...duesTiers.map((t) => t.amount)) : null;
  ```
- Scholarship copy:
  - `minAmount != null` → render existing copy substituting the dynamic value.
  - `minAmount == null` → either hide the scholarship paragraph OR show "Contact your camp leadership for scholarship options." (pick the simpler — hiding it is fine).
- When `duesTiers.length === 0`, hide the tier selector and render an empty state: "Your camp hasn't configured dues tiers yet — please check back later or contact your camp leadership."

### 3b. dues-tier-selector
- Remove the `tiers ?? DUES_TIERS` fallback (lines 7, 27). Make `tiers` required `DuesTierInfo[]` (or default to `[]`). Remove the `DUES_TIERS` import. When `tiers.length === 0`, render nothing (caller renders the empty state — see 3a).

### Tests
- `pay-dues/page.test.tsx` if it exists — update assertions that referenced hardcoded 995.
- Adjust `apps/portal/src/lib/content/camp-info.test.ts` to remove assertions on the deleted constants (Task 4 deletes them).

- Commit: `feat(portal): pay-dues — derive scholarship min from db tiers + empty-state`.

## Task 4: Cleanup — delete the dead static price constants

**Files:**
- Modify `apps/portal/src/lib/content/camp-info.ts`.
- Modify `apps/portal/src/lib/content/camp-info.test.ts` (or delete relevant assertions).

### 4a. Remove price constants
- Remove the `DUES_TIERS` array (lines 129-158) and from `DUES_INFO` remove `minAmount`/`maxAmount`/`scholarshipNote` properties (lines 160-179). KEEP `DUES_INFO` as a wrapper if it still has other fields (read the file to see what else is there); strip only the price-related properties. KEEP `DuesTier`/`DuesTierInfo` type definitions (consumers still need the interface). KEEP `getMinimumTierForTransport` (Phase 2). Add a brief inline comment on `getMinimumTierForTransport` noting the hardcoded "supporter" slug is a known Phase-2 gap.
- Update any barrel `index.ts` re-exporting these constants. Run a grep for `DUES_TIERS|DUES_INFO\.(minAmount|maxAmount|scholarshipNote)` to confirm no stragglers across `apps/portal/src/**` and `packages/**`.

### 4b. Root duplicates
- Do **not** touch root `src/lib/content/camp-info.ts`, `src/lib/dues-tiers.ts`, or `src/app/api/member/dues/route.ts` in this PR. Document in the PR body that they're orphaned (root `(portal)` tree was deleted in PR #491) and worth a separate cleanup pass. Skipping avoids accidentally breaking the analytics consumers in root.

- Commit: `chore(portal): drop hardcoded DUES_TIERS / DUES_INFO price constants`.

## Task 5: Verification gate
- Lint: `npx biome check apps/portal/src`.
- Tests (root vitest, CI parity): `pnpm exec vitest run apps/portal/src/lib apps/portal/src/components/payments apps/portal/src/app/admin/settings/fees apps/portal/src/app/member/pay-dues`.
- Typecheck: `pnpm build:packages && pnpm --filter @playa-os/portal exec tsc --noEmit`.
- **Portal build (required):** `pnpm --filter @playa-os/portal run build`. Confirms RSC/client boundaries + the admin + member pages compile.
- Commit any formatting fix.

## Self-review
- Camps configure tiers (name/description/price) in portal admin → T2 (delete + isActive + rename + empty state) on the EXISTING fee_tiers edit/add UI.
- Some camps have one tier (or zero) → T1a (fallback removed) + T2 empty state + T3 member empty state.
- No more 995/1747/2747 hardcoded for unseeded camps → T1a + T4.
- Each tier has name/description/price → already true via `fee_tiers` schema; admin UI already exposes all three.
- Phase-2 deferred (call out in PR body): Givebutter widget hardcoded labels, `DUES_TIER_KEYS` closed enum, pricing-windows admin UI, `getMinimumTierForTransport` hardcoded slug, root `src/` dupe deletion.
