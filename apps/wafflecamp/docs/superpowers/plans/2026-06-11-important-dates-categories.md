# Important Dates Categories Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add 3 categories (`meeting`, `burn`, `on_playa`) to `important_dates`, propagate through contracts + admin form + member widget, and DRY the duplicated color maps by exporting a single source of truth.

**Architecture:** One SQL migration replaces the CHECK constraint. The contracts file (`src/lib/contracts/important-dates.ts`) grows three exports (`DATE_CATEGORIES`, `CATEGORY_COLORS`, `CATEGORY_PRIORITY`) and gains a new `CATEGORY_LABELS` map for human display. Two consumers (`edit-date-row.tsx`, `important-dates-widget.tsx`) drop their local color maps and import the shared ones. Tests already iterate `DATE_CATEGORIES`, so coverage of the new categories falls out automatically; we add two explicit assertions for the new values and the priority uniqueness invariant.

**Tech Stack:** Postgres CHECK constraint, TypeScript (Next.js App Router, React Server Components), DaisyUI badge classes, Vitest. Supabase local: API 54321, DB 54322, Studio 54323.

---

## File Structure

**Create:**

- `supabase/migrations/00284_extend_important_dates_categories.sql` — drop + recreate the CHECK constraint with 8 values.

**Modify:**

- `src/lib/contracts/important-dates.ts` — extend `DATE_CATEGORIES`, `CATEGORY_COLORS`, `CATEGORY_PRIORITY`; add new `CATEGORY_LABELS` export.
- `src/lib/contracts/important-dates.test.ts` — add explicit valid-category tests for new slugs + priority-uniqueness invariant + label-map completeness.
- `src/app/(portal)/admin/settings/dates/edit-date-row.tsx` — import shared `CATEGORY_COLORS` and `CATEGORY_LABELS`; add 3 `<option>` entries driven by the shared list; remove the local `categoryColors` map.
- `src/components/dashboard/important-dates-widget.tsx` — import shared `CATEGORY_COLORS` and `CATEGORY_LABELS`; render `CATEGORY_LABELS[d.category]` instead of raw `d.category`; remove the local `categoryColors` map.
- `src/types/database.ts` — regenerated via `pnpm db:types` after the migration applies. Not hand-edited.

**Spec extension** (one small addition beyond the spec): the spec marked a label map as YAGNI, but the member widget renders the raw `category` string. The new `on_playa` slug would display as `on_playa` — ugly. Adding `CATEGORY_LABELS` to contracts is the minimum fix and lives where future MCP / mobile consumers would also reach for it. Single source, no drift.

Each file has a single, focused responsibility. The contracts module is already large but well-organized; we extend the existing "Date Categories" section in place rather than splitting.

---

## Task 1: Create + apply the migration

**Files:**
- Create: `supabase/migrations/00284_extend_important_dates_categories.sql`

- [ ] **Step 1: Verify Supabase local is running**

Run: `supabase status 2>&1 | head -5`
Expected: shows API URL `http://127.0.0.1:54321` and DB URL `postgresql://postgres:postgres@127.0.0.1:54322/postgres`. If not running, start it: `supabase start`.

- [ ] **Step 2: Confirm CHECK constraint name (it's already known but verify against your local DB)**

Run: `psql "postgresql://postgres:postgres@127.0.0.1:54322/postgres" -t -c "SELECT conname FROM pg_constraint WHERE conrelid='important_dates'::regclass AND contype='c';"`
Expected output includes: `important_dates_category_check` and `important_dates_end_date_check`. If `important_dates_category_check` is absent or named differently, stop and report — the migration's DROP CONSTRAINT depends on this exact name.

- [ ] **Step 3: Write the migration**

Create `supabase/migrations/00284_extend_important_dates_categories.sql`:

```sql
-- WAFW-410 — extend important_dates.category to include meeting/burn/on_playa.
-- Original constraint set in migration 00012. Existing rows keep their current
-- category values; all are still valid under the expanded allow-list.

ALTER TABLE important_dates DROP CONSTRAINT important_dates_category_check;
ALTER TABLE important_dates ADD CONSTRAINT important_dates_category_check
  CHECK (
    category IN (
      'dues',
      'documents',
      'tickets',
      'event',
      'meeting',
      'burn',
      'on_playa',
      'other'
    )
  );
```

- [ ] **Step 4: Apply the migration to local DB**

Run: `supabase db reset --local 2>&1 | tail -10`
Expected: ends with `Finished supabase db reset on branch ...` and no SQL errors. If the reset is too disruptive (loses local test data), use the lighter form: `supabase migration up --local 2>&1 | tail -5`.

- [ ] **Step 5: Verify the new constraint allows all 8 values**

Run:

```bash
psql "postgresql://postgres:postgres@127.0.0.1:54322/postgres" -c "
INSERT INTO important_dates (title, date, category, year)
VALUES ('test-meeting', '2026-08-01', 'meeting', 2026),
       ('test-burn', '2026-08-25', 'burn', 2026),
       ('test-on_playa', '2026-08-26', 'on_playa', 2026);
DELETE FROM important_dates WHERE title LIKE 'test-%';"
```

Expected: `INSERT 0 3` then `DELETE 3`. If either fails, the constraint didn't apply correctly.

- [ ] **Step 6: Verify a bad value is still rejected**

Run:

```bash
psql "postgresql://postgres:postgres@127.0.0.1:54322/postgres" -c "
INSERT INTO important_dates (title, date, category, year)
VALUES ('test-bad', '2026-08-01', 'bogus', 2026);" 2>&1
```

Expected: error containing `new row for relation "important_dates" violates check constraint "important_dates_category_check"`.

- [ ] **Step 7: Commit**

```bash
git add supabase/migrations/00284_extend_important_dates_categories.sql
git commit -m "feat(dates): extend important_dates.category with meeting/burn/on_playa"
```

---

## Task 2: Regenerate TypeScript types

**Files:**
- Modify: `src/types/database.ts` (generated)

- [ ] **Step 1: Regenerate types**

Run: `pnpm db:types 2>&1 | tail -5`
Expected: ends without errors. `src/types/database.ts` may or may not change visibly — the CHECK constraint typically isn't reflected in the TS type (`category: string | null`), but running the command is part of the standard schema-change workflow per CLAUDE.md.

- [ ] **Step 2: If `src/types/database.ts` changed, commit; otherwise skip**

Run: `git status src/types/database.ts`
- If changed: `git add src/types/database.ts && git commit -m "chore(types): regenerate database types after 00284"`
- If unchanged: nothing to commit. Continue to Task 3.

---

## Task 3: Extend the contracts module + tests

**Files:**
- Modify: `src/lib/contracts/important-dates.ts`
- Modify: `src/lib/contracts/important-dates.test.ts`

- [ ] **Step 1: Write failing tests for the new categories + label map + priority invariant**

Open `src/lib/contracts/important-dates.test.ts`. Find the existing `describe("Date Categories", ...)` block (starts around line 61). Add a new test inside that describe block, after the existing `CATEGORY_COLORS has all categories` assertion:

```ts
  it("CATEGORY_LABELS has a human label for every category", () => {
    for (const category of DATE_CATEGORIES) {
      expect(CATEGORY_LABELS[category]).toBeDefined();
      expect(CATEGORY_LABELS[category].length).toBeGreaterThan(0);
    }
  });

  it("CATEGORY_PRIORITY values are unique", () => {
    const priorities = Object.values(CATEGORY_PRIORITY);
    expect(new Set(priorities).size).toBe(priorities.length);
  });

  it("accepts the WAFW-410 categories specifically", () => {
    for (const category of ["meeting", "burn", "on_playa"] as const) {
      expect(() => assertValidDateCategory(category)).not.toThrow();
    }
  });

  it("CATEGORY_LABELS renders on_playa as a human-readable label", () => {
    expect(CATEGORY_LABELS.on_playa).toBe("On Playa");
  });
```

Then extend the existing import block at the top of the file to add `CATEGORY_LABELS`:

```ts
import {
  // ... existing imports
  CATEGORY_COLORS,
  CATEGORY_LABELS,
  CATEGORY_PRIORITY,
  // ... rest
} from "./important-dates";
```

(Insert `CATEGORY_LABELS` between `CATEGORY_COLORS` and `CATEGORY_PRIORITY` to maintain alphabetical order if the existing imports are alphabetized.)

- [ ] **Step 2: Run tests to verify they fail**

Run: `node_modules/.bin/vitest run src/lib/contracts/important-dates.test.ts 2>&1 | tail -20`
Expected: failures referencing `CATEGORY_LABELS` (not exported), `assertValidDateCategory("meeting")` (throws because `meeting` isn't in `DATE_CATEGORIES` yet), etc.

- [ ] **Step 3: Update the contracts module**

Open `src/lib/contracts/important-dates.ts`. Replace the existing `DATE_CATEGORIES`, `CATEGORY_COLORS`, and `CATEGORY_PRIORITY` exports (currently around lines 26-61) with:

```ts
/**
 * Categories for important dates
 * - dues: Payment-related deadlines
 * - documents: Document submission deadlines
 * - tickets: Ticket-related dates (sale, transfer deadlines)
 * - event: Generic event milestones (gate opens, etc.) — catch-all
 * - meeting: Pre-camp meetings (all-hands, virgin orientation, etc.)
 * - burn: Official Burning Man burn dates (Man burn, Temple burn)
 * - on_playa: Camp-specific events on playa (Fancy Dinner, theme nights, etc.)
 * - other: Miscellaneous dates
 */
export const DATE_CATEGORIES = [
  "dues",
  "documents",
  "tickets",
  "event",
  "meeting",
  "burn",
  "on_playa",
  "other",
] as const;
export type DateCategory = (typeof DATE_CATEGORIES)[number];

/**
 * Assert valid date category
 */
export function assertValidDateCategory(category: string): asserts category is DateCategory {
  if (!DATE_CATEGORIES.includes(category as DateCategory)) {
    throw new ContractError(
      `Invalid date category: ${category}. Must be one of: ${DATE_CATEGORIES.join(", ")}`,
      "precondition",
    );
  }
}

/**
 * Human-readable display labels. Used by admin form dropdown options and the
 * member-facing widget so snake_case slugs (`on_playa`) render as proper
 * English ("On Playa"). Single source — do not duplicate in components.
 */
export const CATEGORY_LABELS: Record<DateCategory, string> = {
  dues: "Dues",
  documents: "Documents",
  tickets: "Tickets",
  event: "Event",
  meeting: "Meeting",
  burn: "Burn",
  on_playa: "On Playa",
  other: "Other",
};

/**
 * Category display colors (for UI consistency). DaisyUI badge classes.
 */
export const CATEGORY_COLORS: Record<DateCategory, string> = {
  dues: "badge-primary",
  documents: "badge-secondary",
  tickets: "badge-error",
  event: "badge-outline",
  meeting: "badge-info",
  burn: "badge-warning",
  on_playa: "badge-accent",
  other: "badge-ghost",
};

/**
 * Category priority for sorting (lower = higher priority).
 * Payment / admin obligations come first, then the specific event types in
 * user-facing importance order (burn > on_playa > meeting), then generic
 * event, then other.
 */
export const CATEGORY_PRIORITY: Record<DateCategory, number> = {
  dues: 1,
  tickets: 2,
  documents: 3,
  burn: 4,
  on_playa: 5,
  meeting: 6,
  event: 7,
  other: 8,
};
```

- [ ] **Step 4: Run tests, expect PASS**

Run: `node_modules/.bin/vitest run src/lib/contracts/important-dates.test.ts 2>&1 | tail -10`
Expected: all tests in `Date Categories` describe block pass; no other tests in the file regress.

- [ ] **Step 5: Lint + tsc**

Run: `node_modules/.bin/biome check src/lib/contracts/important-dates.ts src/lib/contracts/important-dates.test.ts && node_modules/.bin/tsc --noEmit 2>&1 | tail -5`
Expected: both clean. If biome complains about formatting, run `node_modules/.bin/biome check --write` on those two files.

- [ ] **Step 6: Commit**

```bash
git add src/lib/contracts/important-dates.ts src/lib/contracts/important-dates.test.ts
git commit -m "feat(dates): extend category contracts with meeting/burn/on_playa + CATEGORY_LABELS"
```

---

## Task 4: Wire shared maps into the admin form

**Files:**
- Modify: `src/app/(portal)/admin/settings/dates/edit-date-row.tsx`

- [ ] **Step 1: Update the admin form to use shared contracts**

Open `src/app/(portal)/admin/settings/dates/edit-date-row.tsx`. Make these specific changes:

(a) Add an import at the top of the file, after the existing imports:

```ts
import { CATEGORY_COLORS, CATEGORY_LABELS, DATE_CATEGORIES, type DateCategory } from "@/lib/contracts/important-dates";
```

(b) Delete the local `categoryColors` constant (currently lines 23-29):

```ts
const categoryColors: Record<string, string> = {
  dues: "badge-primary",
  documents: "badge-secondary",
  tickets: "badge-error",
  event: "badge-outline",
  other: "badge-outline",
};
```

(c) Replace the hand-rolled `<option>` block (currently lines 121-125) with a driven-from-contract loop:

```tsx
{DATE_CATEGORIES.map((cat) => (
  <option key={cat} value={cat}>
    {CATEGORY_LABELS[cat]}
  </option>
))}
```

(d) Replace the two references to the local `categoryColors` map (currently around line 179) with the shared one. The line:

```tsx
<span className={`badge ${categoryColors[date.category ?? "event"] || "badge-outline"}`}>
  {date.category ?? "event"}
</span>
```

becomes:

```tsx
<span className={`badge ${CATEGORY_COLORS[(date.category ?? "event") as DateCategory] || "badge-outline"}`}>
  {CATEGORY_LABELS[(date.category ?? "event") as DateCategory] || (date.category ?? "event")}
</span>
```

The `as DateCategory` cast is necessary because `date.category` is typed as `string | null` from the DB; the fallback chain (`|| (date.category ?? "event")`) protects against future stale-DB values that haven't been migrated yet.

- [ ] **Step 2: Lint + tsc**

Run: `node_modules/.bin/biome check src/app/\(portal\)/admin/settings/dates/edit-date-row.tsx && node_modules/.bin/tsc --noEmit 2>&1 | tail -5`
Expected: clean.

- [ ] **Step 3: Manual smoke (record observation; no automated test for this file)**

Run: `pnpm dev` (or skip if already running) and visit `http://localhost:3000/admin/settings/dates`. Edit any row. Confirm the dropdown shows 8 options labelled: Dues, Documents, Tickets, Event, Meeting, Burn, On Playa, Other. Save with `Burn` selected. Confirm the row's badge renders with `badge-warning` color and label "Burn". Save with `On Playa`. Confirm badge renders with `badge-accent` and label "On Playa".

If the dev server isn't easy to spin up in your environment, skip this step and rely on the test suite + manual verification post-deploy.

- [ ] **Step 4: Commit**

```bash
git add 'src/app/(portal)/admin/settings/dates/edit-date-row.tsx'
git commit -m "refactor(admin-dates): use shared CATEGORY_COLORS + CATEGORY_LABELS"
```

---

## Task 5: Wire shared maps into the member dashboard widget

**Files:**
- Modify: `src/components/dashboard/important-dates-widget.tsx`

- [ ] **Step 1: Update the widget to use shared contracts**

Open `src/components/dashboard/important-dates-widget.tsx`. Make these specific changes:

(a) Add an import at the top, after the lucide-react import:

```ts
import { CATEGORY_COLORS, CATEGORY_LABELS, type DateCategory } from "@/lib/contracts/important-dates";
```

(b) Delete the local `categoryColors` constant (currently lines 16-21):

```ts
const categoryColors: Record<string, string> = {
  dues: "badge-primary",
  documents: "badge-secondary",
  tickets: "badge-error",
  event: "badge-outline",
};
```

(c) Replace the badge render block (currently around lines 57-59):

```tsx
<span className={`badge text-xs ${categoryColors[d.category] || "badge-outline"}`}>
  {d.category}
</span>
```

with:

```tsx
<span className={`badge text-xs ${CATEGORY_COLORS[d.category as DateCategory] || "badge-outline"}`}>
  {CATEGORY_LABELS[d.category as DateCategory] || d.category}
</span>
```

Same fallback rationale as Task 4: `d.category` is typed as `string`; the `|| d.category` tail protects against any future stale DB value that hasn't been added to `DATE_CATEGORIES` yet (it will render the raw slug instead of an empty span).

- [ ] **Step 2: Lint + tsc**

Run: `node_modules/.bin/biome check src/components/dashboard/important-dates-widget.tsx && node_modules/.bin/tsc --noEmit 2>&1 | tail -5`
Expected: clean.

- [ ] **Step 3: Commit**

```bash
git add src/components/dashboard/important-dates-widget.tsx
git commit -m "refactor(dashboard): use shared CATEGORY_COLORS + CATEGORY_LABELS in important-dates widget"
```

---

## Task 6: Final test pass + sanity check

- [ ] **Step 1: Run the contracts test suite**

Run: `node_modules/.bin/vitest run src/lib/contracts 2>&1 | tail -10`
Expected: all tests pass. No regressions in unrelated contracts (shift signups, pricing windows, etc.).

- [ ] **Step 2: Run full lint + tsc across the repo**

Run: `node_modules/.bin/biome check src/ 2>&1 | tail -5 && node_modules/.bin/tsc --noEmit 2>&1 | tail -5`
Expected: both clean. If biome flags pre-existing issues outside the modified files, leave them — only fix what this PR touched.

- [ ] **Step 3: Verify the migration still applies cleanly from scratch**

Run: `supabase db reset --local 2>&1 | tail -5`
Expected: completes without errors. This guards against any migration ordering bug introduced by `00284`.

---

## Task 7: File follow-up Linear issues + open PR

- [ ] **Step 1: File two Linear issues for the deferred scope**

Use the WAFW team. Issue 1:

```bash
linear-cli issues create \
  --team WAFW \
  --title "Meeting category: phase 1 — add meeting-shape fields to important_dates" \
  --description "Phase 1 of unifying the meetings table into important_dates (from WAFW-410 follow-up). Add optional location, start_time, end_time, rsvp_url columns to important_dates. Dual-write meetings into important_dates so the meeting category powers member-facing timeline views without retiring the meetings table. RSVP stays on the meetings table for this phase.

Depends on: WAFW-410 landing first.
Successor: WAFW-XXX (phase 2 — full meetings table merge)." \
  --label Improvement \
  --priority 3 \
  --no-pager --quiet
```

Issue 2:

```bash
linear-cli issues create \
  --team WAFW \
  --title "Meeting category: phase 2 — merge meetings table into important_dates" \
  --description "Phase 2 of unifying meetings into important_dates (from WAFW-410 follow-up). Migrate rows from meetings into important_dates with subtype attributes (RSVP, mandatory flag, target group). Port RSVP logic, retire /admin/meetings UI, point member views at important_dates. Multi-PR project.

Depends on: phase 1 (linked above)." \
  --label Improvement \
  --priority 4 \
  --no-pager --quiet
```

Record the returned issue IDs.

- [ ] **Step 2: Push the branch**

```bash
git push -u origin feat/important-dates-categories 2>&1 | tail -3
```

- [ ] **Step 3: Open the PR**

```bash
gh pr create --title "feat(dates): add meeting/burn/on_playa categories (WAFW-410)" --body "$(cat <<'EOF'
## Summary

Extends `important_dates.category` from 5 values to 8 by adding `meeting`, `burn`, and `on_playa`. Closes WAFW-410.

- DB migration `00284` replaces the CHECK constraint; no data backfill needed.
- Contracts module gains a new `CATEGORY_LABELS` map so snake_case slugs (`on_playa`) render as proper English ("On Playa") in the UI. Existing `CATEGORY_COLORS` / `CATEGORY_PRIORITY` get 3 new entries.
- Admin form (`/admin/settings/dates`) and member widget both drop their local color maps and import the shared ones — DRY win for an existing duplication.
- Tests: existing iteration over `DATE_CATEGORIES` auto-covers the new values; 3 explicit assertions added (specific slugs valid, priority values unique, label-map completeness).

Follow-up Linear issues filed for the larger meeting-table unification (out of scope here).

Spec: `docs/superpowers/specs/2026-06-11-important-dates-categories-design.md`
Plan: `docs/superpowers/plans/2026-06-11-important-dates-categories.md`

## Test plan

- [x] Vitest: contracts suite green (added 4 assertions to Date Categories block)
- [x] Biome + tsc clean
- [x] Migration applies cleanly from \`supabase db reset --local\` and accepts all 8 values; rejects unknown
- [ ] Manual: \`/admin/settings/dates\` dropdown shows 8 options; saving with \`burn\` / \`on_playa\` renders correct badge color + human label
- [ ] Manual: member dashboard widget renders new categories with correct color + label
EOF
)" 2>&1 | tail -3
```

- [ ] **Step 4: Enable auto-merge**

```bash
PR=$(gh pr list --head feat/important-dates-categories --json number --jq '.[0].number')
gh pr merge "$PR" --auto --squash 2>&1 | tail -3
gh pr view "$PR" --json autoMergeRequest,mergeStateStatus --jq '{auto:.autoMergeRequest.enabledBy.login,state:.mergeStateStatus}'
```

Expected: `auto` set to a login (auto-merge armed), `state` is `BLOCKED` (pending CI) or `CLEAN` (will merge immediately).

---

## Self-Review

### Spec coverage

| Spec requirement | Implemented by |
|---|---|
| Migration 00284 replaces CHECK constraint with 8 values | Task 1 |
| `DATE_CATEGORIES` extended to 8 values | Task 3 step 3 |
| `CATEGORY_COLORS` gains `meeting: badge-info, burn: badge-warning, on_playa: badge-accent` | Task 3 step 3 |
| `CATEGORY_PRIORITY` reflows: dues→tickets→documents→burn→on_playa→meeting→event→other | Task 3 step 3 |
| `assertValidDateCategory` accepts new values (auto via iteration); explicit assertion present | Task 3 step 1 + 3 |
| Admin form gets 3 new `<option>` entries | Task 4 step 1 |
| Admin form's local `categoryColors` map removed in favor of shared (DRY win) | Task 4 step 1 |
| Member widget's local `categoryColors` map removed in favor of shared | Task 5 step 1 |
| Display labels: "Meeting" / "Burn" / "On Playa" | `CATEGORY_LABELS` map in Task 3 step 3 |
| `pnpm db:types` after migration | Task 2 |
| 2 follow-up Linear issues filed for meeting-table unification phases | Task 7 step 1 |

**Spec extension noted in the File Structure section:** the spec marked `CATEGORY_LABELS` as YAGNI, but the member widget renders the raw category string — so `on_playa` would display as `on_playa` without humanization. The plan adds `CATEGORY_LABELS` to contracts as the smallest fix. No new gap.

### Placeholder scan

No "TBD", "TODO", or hand-waved error handling in any task. Each step has complete code or an exact command with expected output. Linear issue descriptions reference each other with `WAFW-XXX` placeholders — those become real IDs at file time (Task 7 step 1) and live only in Linear, not in the codebase.

### Type consistency

- `DateCategory` type derived from `DATE_CATEGORIES as const` — used in Task 4 and Task 5 casts (`as DateCategory`) and matches.
- `CATEGORY_LABELS: Record<DateCategory, string>` — same key type as `CATEGORY_COLORS`, `CATEGORY_PRIORITY`. Tests assert label-map completeness against `DATE_CATEGORIES`.
- All 4 contract exports use the same set of 8 keys; the priority-uniqueness test catches accidental collisions.
- Function signatures unchanged across tasks (`assertValidDateCategory` keeps its `asserts` overload).
