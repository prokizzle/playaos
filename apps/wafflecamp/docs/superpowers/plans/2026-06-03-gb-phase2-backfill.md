# Givebutter Direct API — Phase 2: Backfill Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Populate `scholarships.givebutter_discount_code_id` for every existing assigned/used scholarship by matching local `promo_code` text against the Base Dues campaign's discount codes in Givebutter. Pause scholarship CRUD writes during backfill via a feature-flag env var so no rows are inserted mid-walk.

**Architecture:** A standalone Node CLI script (`scripts/backfill-givebutter-scholarship-codes.ts`) reads all NULL-`givebutter_discount_code_id` scholarships, pulls the discount-codes catalog from Givebutter, joins by uppercase code text, and updates locally. Multi-match → conflict report. No-match → orphan report. Idempotent (only touches NULL rows). Behind `SCHOLARSHIPS_MAINTENANCE_MODE=true` Vercel env var that puts all scholarship server actions into read-only mode.

**Tech Stack:** Node 20+ (Vercel runtime), Supabase JS client, the `GivebutterClient` from Phase 1.

**Spec:** [`docs/superpowers/specs/2026-06-03-givebutter-direct-api-integration-design.md`](../specs/2026-06-03-givebutter-direct-api-integration-design.md)

**Depends on:** Phase 1 plan (`2026-06-03-gb-phase1-foundation.md`) merged + deployed. `givebutter_active_tier` row exists for `base_dues`.

---

## File structure

**Created:**
- `scripts/backfill-givebutter-scholarship-codes.ts`
- `scripts/output/.gitignore` (ignore `*.csv`)
- `src/lib/maintenance-mode.ts` — single helper used by all scholarship server actions
- `src/components/maintenance-banner.tsx` — DaisyUI alert shown on `/admin/scholarships` when active

**Modified:**
- `src/app/(portal)/admin/scholarships/actions.ts` — `createScholarship`, `updateScholarshipStatus`, `markScholarshipExpired`, `markScholarshipUsed`, `deleteScholarship` all guarded by maintenance mode at the top
- `src/app/(portal)/admin/scholarships/page.tsx` — render banner when maintenance mode active
- `.env.example` — add `SCHOLARSHIPS_MAINTENANCE_MODE`

---

## Task 1: Maintenance-mode helper + tests

**Files:**
- Create: `src/lib/maintenance-mode.ts`
- Create: `src/lib/maintenance-mode.test.ts`

- [ ] **Step 1.1: Write failing test**

```ts
// src/lib/maintenance-mode.test.ts
import { afterEach, describe, expect, it, vi } from "vitest";

import { isScholarshipsInMaintenanceMode, requireNotInMaintenanceMode } from "./maintenance-mode";

describe("scholarships maintenance mode", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("returns false when env var unset", () => {
    expect(isScholarshipsInMaintenanceMode()).toBe(false);
  });

  it("returns true when env var = 'true'", () => {
    vi.stubEnv("SCHOLARSHIPS_MAINTENANCE_MODE", "true");
    expect(isScholarshipsInMaintenanceMode()).toBe(true);
  });

  it("requireNotInMaintenanceMode throws when active", () => {
    vi.stubEnv("SCHOLARSHIPS_MAINTENANCE_MODE", "true");
    expect(() => requireNotInMaintenanceMode()).toThrow(/maintenance/i);
  });

  it("requireNotInMaintenanceMode is a no-op when inactive", () => {
    expect(() => requireNotInMaintenanceMode()).not.toThrow();
  });
});
```

- [ ] **Step 1.2: Run — verify fails**

Run: `pnpm vitest run src/lib/maintenance-mode.test.ts`
Expected: FAIL — module not found.

- [ ] **Step 1.3: Implement**

```ts
// src/lib/maintenance-mode.ts
import { ConflictError } from "@/lib/errors/errors";

export function isScholarshipsInMaintenanceMode(): boolean {
  return process.env.SCHOLARSHIPS_MAINTENANCE_MODE === "true";
}

export function requireNotInMaintenanceMode(): void {
  if (isScholarshipsInMaintenanceMode()) {
    throw new ConflictError(
      "Scholarships are temporarily read-only for migration. Try again in a few minutes.",
    );
  }
}
```

- [ ] **Step 1.4: Run — verify passes**

Run: `pnpm vitest run src/lib/maintenance-mode.test.ts`
Expected: PASS (4 tests).

- [ ] **Step 1.5: Commit**

```bash
git add src/lib/maintenance-mode.ts src/lib/maintenance-mode.test.ts
git commit -m "feat: scholarships maintenance-mode helper"
```

---

## Task 2: Guard scholarship server actions

**Files:**
- Modify: `src/app/(portal)/admin/scholarships/actions.ts`

- [ ] **Step 2.1: Inject the guard at the top of each mutating action**

For each of these functions in `src/app/(portal)/admin/scholarships/actions.ts`, add `requireNotInMaintenanceMode()` as the first call **inside** the `withErrorHandling` callback (so the thrown `ConflictError` is wrapped into a `Result`):

- `createScholarship`
- `updateScholarshipStatus`
- `markScholarshipExpired`
- `markScholarshipUsed`
- `deleteScholarship`

For the form-action wrappers (`createScholarshipFromForm`, `markScholarshipExpired`, `markScholarshipUsed`, `deleteScholarshipFromForm`) that don't go through `withErrorHandling`, add a `try/catch` that surfaces the error via the redirect/banner pattern.

Add the import:

```ts
import { requireNotInMaintenanceMode } from "@/lib/maintenance-mode";
```

Example for `createScholarship`:

```ts
export async function createScholarship(input: CreateScholarshipInput) {
  return withErrorHandling(
    async () => {
      requireNotInMaintenanceMode();
      await requireAuth();
      await requireScholarshipRole();
      // ... rest unchanged ...
    },
    { action: "createScholarship" },
  );
}
```

- [ ] **Step 2.2: Add tests for the guard**

Append to `src/app/(portal)/admin/scholarships/actions.test.ts`:

```ts
it("createScholarship blocks when maintenance mode active", async () => {
  vi.stubEnv("SCHOLARSHIPS_MAINTENANCE_MODE", "true");
  const result = await createScholarship({ userId: "u1", promoCode: "TEST", discountAmount: 100 });
  expect(result.success).toBe(false);
  expect(result.success ? "" : result.error.message).toMatch(/maintenance/i);
  vi.unstubAllEnvs();
});
```

Repeat the pattern for the other four guarded functions.

- [ ] **Step 2.3: Verify tests pass**

Run: `pnpm vitest run src/app/\(portal\)/admin/scholarships/actions.test.ts`
Expected: existing tests still pass + new ones pass.

- [ ] **Step 2.4: Commit**

```bash
git add src/app/\(portal\)/admin/scholarships/actions.ts src/app/\(portal\)/admin/scholarships/actions.test.ts
git commit -m "feat(scholarships): block CRUD when SCHOLARSHIPS_MAINTENANCE_MODE=true"
```

---

## Task 3: Admin banner

**Files:**
- Create: `src/components/maintenance-banner.tsx`
- Modify: `src/app/(portal)/admin/scholarships/page.tsx`

- [ ] **Step 3.1: Write the banner component**

```tsx
// src/components/maintenance-banner.tsx
interface MaintenanceBannerProps {
  message: string;
}

export function MaintenanceBanner({ message }: MaintenanceBannerProps) {
  return (
    <div role="alert" className="alert alert-warning border-warning/30 bg-warning/10">
      <svg
        xmlns="http://www.w3.org/2000/svg"
        className="h-6 w-6 shrink-0 stroke-current"
        fill="none"
        viewBox="0 0 24 24"
        aria-hidden="true"
      >
        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2"
              d="M12 9v2m0 4h.01M5.07 19h13.86c1.54 0 2.5-1.67 1.73-3L13.73 4a2 2 0 0 0-3.46 0L3.34 16c-.77 1.33.19 3 1.73 3z" />
      </svg>
      <span>{message}</span>
    </div>
  );
}
```

- [ ] **Step 3.2: Render the banner conditionally on the scholarships page**

Read `src/app/(portal)/admin/scholarships/page.tsx`. Above the main `<PageHeader>`, add:

```tsx
import { isScholarshipsInMaintenanceMode } from "@/lib/maintenance-mode";
import { MaintenanceBanner } from "@/components/maintenance-banner";

// ... in the component body ...
{isScholarshipsInMaintenanceMode() && (
  <MaintenanceBanner message="Scholarships are temporarily read-only for migration. New scholarships, edits, and deletes are paused. Try again in a few minutes." />
)}
```

- [ ] **Step 3.3: Verify compile**

Run: `npx tsc --noEmit -p tsconfig.json`

- [ ] **Step 3.4: Smoke test locally**

Set `SCHOLARSHIPS_MAINTENANCE_MODE=true` in `.env.local`, restart `pnpm dev`. Hit `/admin/scholarships`. Banner shows. Try creating a scholarship via the form; expect the maintenance error. Unset, restart, confirm banner gone + creation works.

- [ ] **Step 3.5: Commit**

```bash
git add src/components/maintenance-banner.tsx src/app/\(portal\)/admin/scholarships/page.tsx
git commit -m "feat(admin): maintenance banner on scholarships page"
```

---

## Task 4: Env var documentation

**Files:**
- Modify: `.env.example`

- [ ] **Step 4.1: Document the var**

Append to `.env.example`:

```bash
# Phase 2 backfill ONLY. Set to "true" to freeze scholarship CRUD writes
# while the backfill script runs. UNSET (or "false") for normal operation.
SCHOLARSHIPS_MAINTENANCE_MODE=
```

- [ ] **Step 4.2: Commit**

```bash
git add .env.example
git commit -m "chore: document SCHOLARSHIPS_MAINTENANCE_MODE"
```

---

## Task 5: Backfill script scaffold

**Files:**
- Create: `scripts/backfill-givebutter-scholarship-codes.ts`
- Create: `scripts/output/.gitignore`

- [ ] **Step 5.1: gitignore output**

```bash
mkdir -p scripts/output
cat > scripts/output/.gitignore <<'EOF'
*
!.gitignore
EOF
```

- [ ] **Step 5.2: Scaffold the script**

```ts
// scripts/backfill-givebutter-scholarship-codes.ts
import { writeFileSync } from "node:fs";
import { join } from "node:path";

import { createClient } from "@supabase/supabase-js";

import { GivebutterClient } from "@/lib/givebutter/client";
import type { Database } from "@/types/database";

const NOW = new Date();
const STAMP = NOW.toISOString().slice(0, 10).replace(/-/g, "");
const OUT_DIR = join(process.cwd(), "scripts/output");

interface Scholarship {
  id: string;
  user_id: string;
  promo_code: string;
  year: number;
}

interface OrphanRow {
  scholarship_id: string;
  user_id: string;
  promo_code: string;
  year: number;
  reason: string;
}

interface ConflictRow {
  scholarship_id: string;
  promo_code: string;
  matched_gb_ids: number[];
}

function writeCsv(name: string, rows: Record<string, unknown>[]) {
  if (rows.length === 0) return null;
  const headers = Object.keys(rows[0]);
  const lines = [
    headers.join(","),
    ...rows.map((r) => headers.map((h) => JSON.stringify(r[h] ?? "")).join(",")),
  ];
  const path = join(OUT_DIR, `${name}-${STAMP}.csv`);
  writeFileSync(path, lines.join("\n"));
  return path;
}

async function main() {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL ?? process.env.SUPABASE_URL;
  // Repo convention (src/lib/supabase/env.ts) accepts either SERVICE_ROLE_KEY or SECRET_KEY.
  const serviceRole = process.env.SUPABASE_SERVICE_ROLE_KEY ?? process.env.SUPABASE_SECRET_KEY;
  if (!supabaseUrl || !serviceRole) {
    throw new Error("SUPABASE_URL + (SUPABASE_SERVICE_ROLE_KEY or SUPABASE_SECRET_KEY) required");
  }
  const supabase = createClient<Database>(supabaseUrl, serviceRole);
  const client = new GivebutterClient({ readonly: true });   // read-only — backfill only reads/writes via Supabase

  // 1. Discover active Base Dues campaign id
  // biome-ignore lint/suspicious/noExplicitAny: pre-types
  const { data: tier, error: tierError } = await (supabase as any)
    .from("givebutter_active_tier")
    .select("campaign_id")
    .eq("tier", "base_dues")
    .maybeSingle();
  if (tierError || !tier) throw new Error(`No active Base Dues tier configured: ${tierError?.message ?? "missing row"}`);
  const campaignId: number = tier.campaign_id;

  // 2. Load all Givebutter codes for that campaign
  const gbCodes: { id: number; code: string; active: boolean; used: number }[] = [];
  let page = 1;
  while (true) {
    const { data, meta } = await client.listDiscountCodes(campaignId, { page });
    for (const c of data) gbCodes.push({ id: c.id, code: c.code, active: c.active, used: c.used });
    if (meta.current_page >= meta.last_page) break;
    page++;
  }
  console.log(`Loaded ${gbCodes.length} Givebutter codes for campaign ${campaignId}`);

  // 3. Bucket by uppercased code
  const byCode = new Map<string, { id: number; code: string; active: boolean; used: number }[]>();
  for (const c of gbCodes) {
    const key = c.code.toUpperCase();
    const bucket = byCode.get(key) ?? [];
    bucket.push(c);
    byCode.set(key, bucket);
  }

  // 4. Read all unlinked scholarships
  // biome-ignore lint/suspicious/noExplicitAny: pre-types
  const { data: scholarships, error: schError } = await (supabase as any)
    .from("scholarships")
    .select("id, user_id, promo_code, year")
    .is("givebutter_discount_code_id", null);
  if (schError) throw new Error(schError.message);

  let backfilled = 0;
  const orphans: OrphanRow[] = [];
  const conflicts: ConflictRow[] = [];

  for (const s of (scholarships ?? []) as Scholarship[]) {
    const key = s.promo_code.toUpperCase();
    const matches = byCode.get(key) ?? [];

    if (matches.length === 0) {
      orphans.push({
        scholarship_id: s.id, user_id: s.user_id, promo_code: s.promo_code, year: s.year,
        reason: "No Givebutter code matches",
      });
      continue;
    }

    if (matches.length > 1) {
      conflicts.push({ scholarship_id: s.id, promo_code: s.promo_code, matched_gb_ids: matches.map((m) => m.id) });
      continue;
    }

    const gb = matches[0];
    // biome-ignore lint/suspicious/noExplicitAny: pre-types
    const { error: updateError } = await (supabase as any)
      .from("scholarships")
      .update({
        givebutter_discount_code_id: gb.id,
        gb_active: gb.active,
        gb_used: gb.used,
        gb_last_synced_at: new Date().toISOString(),
      })
      .eq("id", s.id);
    if (updateError) throw new Error(`Failed to update scholarship ${s.id}: ${updateError.message}`);
    backfilled++;
  }

  const orphansPath = writeCsv("orphans", orphans);
  const conflictsPath = writeCsv("conflicts", conflicts);

  console.log(`Backfilled: ${backfilled}`);
  console.log(`Orphaned:   ${orphans.length}  ${orphansPath ?? ""}`);
  console.log(`Conflicts:  ${conflicts.length}  ${conflictsPath ?? ""}`);

  if (conflicts.length > 0) {
    console.error("RESOLVE CONFLICTS MANUALLY BEFORE RE-RUNNING.");
    process.exit(2);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
```

- [ ] **Step 5.3: Verify compile**

`scripts/` is excluded from the default `tsconfig.json` (see `tsconfig.json:26-35`), so `npx tsc --noEmit -p tsconfig.json` won't actually check the new file. Use a one-off compile that explicitly includes the script + path aliases:

```bash
npx tsc --noEmit --module esnext --moduleResolution bundler --target es2022 \
  --strict --skipLibCheck \
  --baseUrl . --paths '{"@/*":["src/*"]}' \
  scripts/backfill-givebutter-scholarship-codes.ts
```

Expected: clean. If you see "Cannot find module '@/...'", the `--paths` flag isn't being honored — fall back to `pnpm exec tsx --eval "import('./scripts/backfill-givebutter-scholarship-codes')"` which exercises the resolver + types via tsx.

- [ ] **Step 5.4: Commit**

```bash
git add scripts/backfill-givebutter-scholarship-codes.ts scripts/output/.gitignore
git commit -m "feat(scripts): backfill scholarship Givebutter code ids"
```

---

## Task 6: Local smoke test of the backfill

- [ ] **Step 6.1: Seed local DB with a known scholarship**

```sql
-- Use a real promo_code that exists in the test Givebutter campaign 582863
-- (e.g. 'SCHOLAR400' is visible in the catalog).
INSERT INTO scholarships (user_id, promo_code, discount_amount, year, status)
SELECT id, 'SCHOLAR400', 595, 2026, 'assigned'
FROM profiles
WHERE email = 'avery.stone@example.com'
LIMIT 1;
```

(If the local DB doesn't have that member's profile, create one first or use a different promo code that exists.)

- [ ] **Step 6.2: Verify `givebutter_active_tier` exists locally**

```sql
SELECT * FROM givebutter_active_tier WHERE tier = 'base_dues';
```

If empty: sync catalog + set tier via the admin UI first.

- [ ] **Step 6.3: Run the script**

```bash
SUPABASE_URL=$(supabase status --output env | awk -F= '/^API_URL=/ {print $2}') \
SUPABASE_SERVICE_ROLE_KEY=$(supabase status --output env | awk -F= '/^SERVICE_ROLE_KEY=/ {print $2}') \
GIVEBUTTER_API_TOKEN=<token-from-1password> \
GIVEBUTTER_API_READONLY=true \
pnpm exec tsx scripts/backfill-givebutter-scholarship-codes.ts
```

Expected output:
```
Loaded N Givebutter codes for campaign 582863
Backfilled: 1
Orphaned:   0
Conflicts:  0
```

- [ ] **Step 6.4: Verify the row updated**

```sql
SELECT id, promo_code, givebutter_discount_code_id, gb_active, gb_used, gb_last_synced_at
FROM scholarships
WHERE promo_code = 'SCHOLAR400';
```

`givebutter_discount_code_id` should be populated; snapshot columns set.

- [ ] **Step 6.5: Idempotency check — re-run the script**

Re-run the same command. Expect:
```
Backfilled: 0
Orphaned:   0
Conflicts:  0
```

(Because the unique partial index excludes already-linked rows.)

- [ ] **Step 6.6: Commit any fixes**

If the script needed adjustments (e.g. type coercion issues), commit them now with a `fix(scripts):` message.

---

## Task 7: Prod cutover dry-run (against staging) and runbook

**Files:**
- Create: `docs/runbooks/givebutter-phase2-backfill.md`

- [ ] **Step 7.1: Write the runbook**

```markdown
# Phase 2 Backfill Runbook

## Pre-flight (~ 1 day before cutover)

1. Verify Phase 1 is merged + deployed (Vercel main).
2. Verify `givebutter_active_tier` row exists in prod pointing at the current camp year's Base Dues campaign.
3. Verify `GIVEBUTTER_API_TOKEN` set in Vercel + accessible via 1Password.
4. Drop a Slack message in #engineering: "Phase 2 backfill window TOMORROW 09:00 ET. Scholarship CRUD will be paused ~15 min."

## Cutover window

1. **Set maintenance mode in Vercel** (Production env):
   - `SCHOLARSHIPS_MAINTENANCE_MODE=true`
   - Trigger redeploy (Vercel applies env-var changes via redeploy).
2. **Wait 30 seconds** for in-flight server actions to settle.
3. **Verify guard active**: hit `https://wafflecamp.com/admin/scholarships` — banner should display. Try creating a scholarship via the form — expect maintenance error.
4. **Run the backfill** locally with prod env vars:
   ```bash
   SUPABASE_URL=<prod-url> SUPABASE_SERVICE_ROLE_KEY=<prod-service-role> \
   GIVEBUTTER_API_TOKEN=<prod-token> GIVEBUTTER_API_READONLY=true \
   pnpm exec tsx scripts/backfill-givebutter-scholarship-codes.ts
   ```
5. **Review output**:
   - `Backfilled: N` — expected number based on prod scholarships count.
   - `Orphaned: K` — review `scripts/output/orphans-YYYYMMDD.csv`. For each, decide: create code in Givebutter (then re-run script), or mark scholarship `expired` via SQL.
   - `Conflicts: M` — review `scripts/output/conflicts-YYYYMMDD.csv`. Resolve manually (rename one code, delete the duplicate, etc.) then re-run.
6. **Re-run the script once** to pick up any rows inserted in the brief window between maintenance-mode-on and the first script run (idempotent).
7. **Verify** in prod via SQL:
   ```sql
   SELECT count(*) FROM scholarships WHERE givebutter_discount_code_id IS NULL AND status != 'expired';
   ```
   Expected: 0. If not, re-run the script or triage orphans.
8. **Deploy Phase 3 PR.**
9. **Remove maintenance mode**: in Vercel, delete `SCHOLARSHIPS_MAINTENANCE_MODE` env var (or set to empty). Trigger redeploy.
10. **Confirm** by creating a test scholarship via the admin UI.

## Rollback

If the backfill discovers a critical issue:
1. Drop a Slack message: "Phase 2 backfill aborted, scholarships still in maintenance mode while we investigate."
2. Leave `SCHOLARSHIPS_MAINTENANCE_MODE=true` in place.
3. No data damage — the script either updates a row or it doesn't; nothing destructive.
4. Investigate orphans/conflicts; fix; re-run.
5. Once happy, follow the cutover from step 8.

## Success criteria

- All non-expired scholarships have `givebutter_discount_code_id` populated.
- Orphans CSV reviewed; each triaged.
- Conflicts CSV is empty.
- Admin can create a test scholarship after maintenance mode flips off.
```

- [ ] **Step 7.2: Commit runbook**

```bash
git add docs/runbooks/givebutter-phase2-backfill.md
git commit -m "docs: Phase 2 backfill runbook"
```

---

## Task 8: PR + merge

- [ ] **Step 8.1: Run final checks**

```bash
pnpm vitest run && npx tsc --noEmit -p tsconfig.json && npx biome check
```

Expected: all green.

- [ ] **Step 8.2: Push branch + open PR**

```bash
git push -u origin fix/gb-phase2-backfill
gh pr create --title "Givebutter Phase 2 — Backfill + maintenance mode" --body "$(cat <<'EOF'
## Summary

- Adds `SCHOLARSHIPS_MAINTENANCE_MODE` env var that pauses all scholarship CRUD writes.
- Adds banner on `/admin/scholarships` when active.
- Adds `scripts/backfill-givebutter-scholarship-codes.ts` to populate `givebutter_discount_code_id` on existing scholarships.
- Adds runbook at `docs/runbooks/givebutter-phase2-backfill.md`.

## Test plan

- [x] Local smoke: created a test scholarship with a known Givebutter code; script populated the FK + snapshot columns.
- [x] Idempotency check: re-running the script produces 0 backfilled, 0 orphans, 0 conflicts.
- [ ] After merge: run the cutover per the runbook against prod during the maintenance window.
EOF
)"
```

---

## Phase 2 done when:

- PR merged.
- Production cutover completed per runbook.
- `scholarships` table has zero NULL `givebutter_discount_code_id` for non-expired rows.
- Orphan CSV triaged; conflicts resolved.
- `SCHOLARSHIPS_MAINTENANCE_MODE` removed from Vercel.

**Phase 3 (cutover) is unblocked at this point.**
