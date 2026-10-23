# Settings Cleanup Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Remove unused Pricing Windows and Google Data settings pages; rename and filter the Fees page to RV Fees only; clean up orphaned DB rows.

**Architecture:** Pure deletion + targeted edits. No new abstractions. Remove files, strip nav entries, update cache invalidation, add a data-only migration. All RV fee calculation logic is untouched.

**Tech Stack:** Next.js 14 App Router, Supabase (postgres), Vitest, Biome

---

### Task 1: Delete Pricing Windows page

**Files:**
- Delete: `src/app/(portal)/admin/settings/pricing/page.tsx`
- Delete: `src/app/(portal)/admin/settings/pricing/actions.ts`
- Delete: `src/app/(portal)/admin/settings/pricing/actions.test.ts`

**Step 1: Delete the three files**

```bash
rm src/app/\(portal\)/admin/settings/pricing/page.tsx
rm src/app/\(portal\)/admin/settings/pricing/actions.ts
rm src/app/\(portal\)/admin/settings/pricing/actions.test.ts
rmdir src/app/\(portal\)/admin/settings/pricing/
```

**Step 2: Run tests to confirm nothing breaks**

```bash
pnpm test
```

Expected: all tests pass (no tests imported from pricing/)

**Step 3: Commit**

```bash
git add -A
git commit -m "chore: remove unused Pricing Windows settings page"
```

---

### Task 2: Delete Google Data settings page

**Files:**
- Delete: `src/app/(portal)/admin/settings/google-data/page.tsx`
- Delete: `src/app/(portal)/admin/settings/google-data/actions.ts`
- Delete: `src/app/(portal)/admin/settings/google-data/google-data-actions.tsx`

**Step 1: Delete the files**

```bash
rm src/app/\(portal\)/admin/settings/google-data/page.tsx
rm src/app/\(portal\)/admin/settings/google-data/actions.ts
rm src/app/\(portal\)/admin/settings/google-data/google-data-actions.tsx
rmdir src/app/\(portal\)/admin/settings/google-data/
```

**Step 2: Run tests**

```bash
pnpm test
```

Expected: all tests pass

**Step 3: Commit**

```bash
git add -A
git commit -m "chore: remove unused Google Data settings page"
```

---

### Task 3: Remove nav entries for deleted pages

**Files:**
- Modify: `src/components/admin-nav.tsx`

The nav has these entries (around line 151-157):
```ts
{ href: "/admin/settings/fees", label: "Fee Tiers", requiredRole: "finance" },
{ href: "/admin/settings/pricing", label: "Pricing Windows", requiredRole: "finance" },
// ...
{ href: "/admin/settings/google-data", label: "Google Data" },
```

**Step 1: Remove the Pricing Windows and Google Data nav entries, and update the Fees label**

Change:
```ts
{ href: "/admin/settings/fees", label: "Fee Tiers", requiredRole: "finance" },
{ href: "/admin/settings/pricing", label: "Pricing Windows", requiredRole: "finance" },
```
To:
```ts
{ href: "/admin/settings/fees", label: "RV Fees", requiredRole: "finance" },
```

And remove the `google-data` entry entirely.

**Step 2: Run lint**

```bash
npx biome check src/components/admin-nav.tsx
```

Expected: no errors

**Step 3: Commit**

```bash
git add src/components/admin-nav.tsx
git commit -m "chore: update settings nav — remove Pricing and Google Data, rename Fees to RV Fees"
```

---

### Task 4: Remove cache invalidation entries for deleted pages

**Files:**
- Modify: `src/lib/cache/invalidate.ts`
- Modify: `src/lib/cache/invalidate.test.ts`

**Step 1: Remove from `invalidate.ts` (lines 83–84)**

Remove these two lines:
```ts
settingsFees: () => revalidatePath("/admin/settings/fees"),
settingsPricing: () => revalidatePath("/admin/settings/pricing"),
```

Note: `settingsFees` is still called from `fees/actions.ts`, so keep it but rename won't be needed — just leave `settingsFees` (it still points to a valid page). Actually, keep `settingsFees` since the fees page still exists. Only remove `settingsPricing`.

Remove only:
```ts
settingsPricing: () => revalidatePath("/admin/settings/pricing"),
```

**Step 2: Remove from `invalidate.test.ts` (lines 236–240)**

Remove:
```ts
it("settingsPricing invalidates /admin/settings/pricing", () => {
  invalidate.settingsPricing();
  expect(revalidatePath).toHaveBeenCalledWith("/admin/settings/pricing");
  expect(revalidatePath).toHaveBeenCalledTimes(1);
});
```

**Step 3: Run tests**

```bash
pnpm test src/lib/cache/invalidate.test.ts
```

Expected: all tests pass

**Step 4: Commit**

```bash
git add src/lib/cache/invalidate.ts src/lib/cache/invalidate.test.ts
git commit -m "chore: remove settingsPricing cache invalidation"
```

---

### Task 5: Update fees page to RV Fees only

**Files:**
- Modify: `src/app/(portal)/admin/settings/fees/page.tsx`
- Modify: `src/app/(portal)/admin/settings/fees/actions.ts`

**Step 1: Filter fees page to RV tiers only and update heading**

Replace the page query to filter by RV tier names, and update heading/description. The full new `page.tsx`:

```tsx
import { redirect } from "next/navigation";

import { hasAdminRole } from "@/lib/auth/roles";
import { createClient } from "@/lib/supabase/server";

import { updateFeeTier } from "./actions";

export default async function AdminRvFeesPage() {
  const hasFinance = await hasAdminRole("finance");
  if (!hasFinance) {
    redirect("/admin");
  }

  const supabase = await createClient();
  const year = new Date().getFullYear();

  const { data: feeTiers } = await supabase
    .from("fee_tiers")
    .select("*")
    .eq("year", year)
    .eq("is_active", true)
    .in("name", ["rv_30amp", "rv_50amp"])
    .order("amount", { ascending: true });

  return (
    <div className="container space-y-6 py-6">
      <h1 className="font-bold text-2xl">RV Fees</h1>
      <p className="text-base-content/60">
        Configure RV addon fee amounts for {year}. Changes apply to new RV registrations.
      </p>

      <div className="grid gap-4 md:grid-cols-2">
        {feeTiers?.map((tier) => (
          <div key={tier.id} className="card bg-base-100 shadow">
            <div className="card-body">
              <h2 className="card-title">{tier.display_name}</h2>
              <form action={updateFeeTier.bind(null, tier.id)} className="space-y-4">
                <fieldset className="fieldset">
                  <label className="fieldset-legend" htmlFor={`display_name_${tier.id}`}>
                    Display Name
                  </label>
                  <input
                    id={`display_name_${tier.id}`}
                    name="display_name"
                    defaultValue={tier.display_name}
                    className="input input-bordered w-full bg-base-200"
                  />
                </fieldset>
                <fieldset className="fieldset">
                  <label className="fieldset-legend" htmlFor={`amount_${tier.id}`}>
                    Amount ($)
                  </label>
                  <input
                    id={`amount_${tier.id}`}
                    name="amount"
                    type="number"
                    step="0.01"
                    defaultValue={tier.amount}
                    className="input input-bordered w-full bg-base-200"
                  />
                </fieldset>
                <button type="submit" className="btn btn-primary btn-sm">
                  Save
                </button>
              </form>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
```

**Step 2: Remove `createFeeTier` from `actions.ts`** (no longer needed — tiers are seeded, not created via UI)

New `actions.ts`:
```ts
"use server";

import { invalidate } from "@/lib/cache";
import { logError } from "@/lib/errors/logger";
import { createClient } from "@/lib/supabase/server";

export async function updateFeeTier(id: string, formData: FormData): Promise<void> {
  const supabase = await createClient();

  const displayName = formData.get("display_name") as string;
  const amount = parseFloat(formData.get("amount") as string);

  const { error } = await supabase.from("fee_tiers").update({ display_name: displayName, amount }).eq("id", id);

  if (error) {
    logError(error, { action: "fees" });
    return;
  }

  invalidate.settingsFees();
}
```

**Step 3: Run lint**

```bash
npx biome check src/app/\(portal\)/admin/settings/fees/
```

Expected: no errors

**Step 4: Commit**

```bash
git add src/app/\(portal\)/admin/settings/fees/page.tsx src/app/\(portal\)/admin/settings/fees/actions.ts
git commit -m "feat: rename Fees to RV Fees, filter to rv_30amp/rv_50amp tiers only"
```

---

### Task 6: Update fees actions test

**Files:**
- Modify: `src/app/(portal)/admin/settings/fees/actions.test.ts`

**Step 1: Read the existing test file**

```bash
cat src/app/\(portal\)/admin/settings/fees/actions.test.ts
```

**Step 2: Remove any tests for `createFeeTier`** (the function was deleted in Task 5)

**Step 3: Run tests**

```bash
pnpm test src/app/\(portal\)/admin/settings/fees/actions.test.ts
```

Expected: all remaining tests pass

**Step 4: Commit**

```bash
git add src/app/\(portal\)/admin/settings/fees/actions.test.ts
git commit -m "test: remove createFeeTier tests (function removed)"
```

---

### Task 7: DB migration — delete orphaned fee_tiers and pricing_windows rows

**Files:**
- Create: `supabase/migrations/00198_cleanup_unused_fee_rows.sql`

**Step 1: Create the migration**

```sql
-- Remove orphaned base dues tiers (not used by the application; amounts and names
-- come from Storyblok and Givebutter, not this table).
DELETE FROM fee_tiers
WHERE name NOT IN ('rv_30amp', 'rv_50amp');

-- Remove all pricing_windows rows (feature is unused; pricing is managed
-- entirely through Givebutter campaigns and promo codes).
DELETE FROM pricing_windows;
```

**Step 2: Apply to local Supabase**

```bash
supabase db push --local
```

Expected: migration applies cleanly, no errors

**Step 3: Verify**

```bash
supabase db push --local
# Then check in Studio (localhost:54323) that fee_tiers only has rv_30amp and rv_50amp rows
```

**Step 4: Commit**

```bash
git add supabase/migrations/00198_cleanup_unused_fee_rows.sql
git commit -m "chore(db): delete orphaned base dues fee_tiers and all pricing_windows rows"
```

---

### Task 8: Final check and PR

**Step 1: Run full test suite**

```bash
pnpm test
```

Expected: all tests pass

**Step 2: Run lint**

```bash
npx biome check
```

Expected: no errors

**Step 3: Build check**

```bash
pnpm run build
```

Expected: build succeeds with no TypeScript errors

**Step 4: Open PR**

```bash
git push -u origin HEAD
gh pr create --title "chore: remove unused settings pages (Pricing, Google Data), rename Fees to RV Fees" \
  --body "Removes two unused admin settings pages and cleans up the Fees page to only show RV tiers.

## Changes
- Delete \`/admin/settings/pricing\` (Pricing Windows page — never used; managed via Givebutter)
- Delete \`/admin/settings/google-data\` (Google Data page — built for OAuth demo, not used)
- Rename \`/admin/settings/fees\` → RV Fees; filter to \`rv_30amp\`/\`rv_50amp\` tiers only
- Remove nav entries for deleted pages; rename Fees → RV Fees in nav
- Remove \`settingsPricing\` cache invalidation entry
- DB migration: delete orphaned base dues rows from \`fee_tiers\` and all rows from \`pricing_windows\`"
```
