# Remove Drizzle ORM Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace all Drizzle ORM usage with Supabase client calls, then delete Drizzle infrastructure entirely.

**Architecture:** 12 files import `db` from `@/lib/drizzle`. Each gets migrated to use `createServiceClient()` from `@/lib/supabase/server` (bypasses RLS, matches Drizzle's existing behavior). Transactions become sequential calls with error checking. After migration, delete `src/lib/drizzle/`, `drizzle.config.ts`, and remove deps.

**Tech Stack:** Supabase JS client (`@supabase/supabase-js`), `createServiceClient()` for admin/server contexts.

**Branch:** `chore/db-cleanup-dropped-tables-WAFW-254`

---

### Task 1: Migrate `payments/page.tsx` (lateral join → Supabase select with joins)

**Files:**
- Modify: `src/app/(portal)/admin/payments/page.tsx`

- [ ] **Step 1: Replace Drizzle imports and query**

Remove these imports:
```typescript
import { aliasedTable, desc, eq } from "drizzle-orm";
import { db } from "@/lib/drizzle";
import { duesPayments, payments, profiles } from "@/lib/drizzle/schema/schema";
```

Add:
```typescript
import { createServiceClient } from "@/lib/supabase/server";
```

Replace the Drizzle query block (the `paidByProfile` aliased table + `db.select(...)` chain) with:
```typescript
const admin = createServiceClient();
const { data: transactions, error: txError } = await admin
  .from("dues_payments")
  .select(`
    id, description, dues_type, total, created_at, year, user_id, payment_id,
    profiles!dues_payments_user_id_fkey(name, email),
    paid_by:profiles!dues_payments_paid_by_user_id_fkey(name),
    payments(payment_date, payment_method, payment_status)
  `)
  .eq("year", year)
  .order("created_at", { ascending: false });

if (txError) throw txError;
```

Update field access downstream — Drizzle used camelCase (`duesType`, `createdAt`), Supabase returns snake_case (`dues_type`, `created_at`). Map the transaction rows to match the existing component props interface, or update the component to accept snake_case. Check what the dashboard wrapper component expects and align.

- [ ] **Step 2: Verify build**

```bash
npx tsc --noEmit 2>&1 | head -20
```

- [ ] **Step 3: Commit**

```bash
git add "src/app/(portal)/admin/payments/page.tsx"
git commit -m "refactor: migrate payments page from Drizzle to Supabase client"
```

---

### Task 2: Migrate `contacts/actions.ts` (Drizzle queries → Supabase)

**Files:**
- Modify: `src/app/(portal)/admin/contacts/actions.ts`

- [ ] **Step 1: Read the file and understand all Drizzle calls**

The file uses `db` for queries on `google_contact_sync` and `profiles` tables with Drizzle operators (`eq`, `and`, `count`, `inArray`, `isNull`, `or`). Replace each `db.select().from().where()` chain with equivalent `admin.from().select().eq().is()` Supabase calls.

- [ ] **Step 2: Replace imports**

Remove:
```typescript
import { and, count, eq, inArray, isNull, or } from "drizzle-orm";
import { db } from "@/lib/drizzle";
import { googleContactSync, profiles } from "@/lib/drizzle/schema/schema";
```

Add:
```typescript
import { createServiceClient } from "@/lib/supabase/server";
```

- [ ] **Step 3: Replace each db query**

For each Drizzle query, convert to the Supabase equivalent:
- `db.select().from(googleContactSync).where(eq(...))` → `admin.from("google_contact_sync").select().eq(...)`
- `db.select({ count: count() }).from(...)` → `admin.from(...).select("*", { count: "exact", head: true })`
- `and(eq(...), isNull(...))` → chain `.eq(...).is("column", null)`
- `inArray(col, values)` → `.in("column", values)`
- `or(eq(...), eq(...))` → `.or("col1.eq.val1,col2.eq.val2")`

Read the file fully, convert each query, and check that all return types align with downstream usage.

- [ ] **Step 4: Verify build + tests**

```bash
npx tsc --noEmit 2>&1 | head -20
pnpm test 2>&1 | tail -5
```

- [ ] **Step 5: Commit**

```bash
git add "src/app/(portal)/admin/contacts/actions.ts"
git commit -m "refactor: migrate contacts actions from Drizzle to Supabase client"
```

---

### Task 3: Migrate `contacts/route.ts` (ILIKE search → Supabase)

**Files:**
- Modify: `src/app/api/admin/contacts/route.ts`

- [ ] **Step 1: Replace imports and queries**

Remove Drizzle imports. Add `createServiceClient`.

The key pattern is `sql\`${profiles.phone} ILIKE ${pattern}\`` — replace with Supabase's `.ilike("phone", pattern)` filter.

Convert all `db.select().from(profiles).where(...)` and `db.select().from(googleContactSync).where(...)` chains to Supabase equivalents. The route uses `and()`, `or()`, `eq()`, `ilike()`, `isNull()`, `inArray()`, `count()`, `asc()`, `desc()` — all have Supabase equivalents.

- [ ] **Step 2: Verify build**

```bash
npx tsc --noEmit 2>&1 | head -20
```

- [ ] **Step 3: Commit**

```bash
git add src/app/api/admin/contacts/route.ts
git commit -m "refactor: migrate contacts route from Drizzle to Supabase client"
```

---

### Task 4: Migrate `gates/bulk.ts` (raw SQL → Supabase)

**Files:**
- Modify: `src/lib/gates/bulk.ts`

- [ ] **Step 1: Read the file and understand the raw SQL query**

The file uses `db.execute<Row>(sql\`...\`)` with dynamic SQL construction. Read the full query to understand what it's doing — likely a SELECT with dynamic WHERE conditions and joins.

- [ ] **Step 2: Replace with Supabase query**

Remove Drizzle imports. Add `createServiceClient`.

Convert the raw SQL to a Supabase `.from().select().filter()` chain. If the query is too complex for Supabase's PostgREST syntax (CTEs, complex subqueries), create a Postgres view or RPC function in a migration instead.

- [ ] **Step 3: Verify build + tests**

```bash
npx tsc --noEmit 2>&1 | head -20
pnpm test 2>&1 | tail -5
```

- [ ] **Step 4: Commit**

```bash
git add src/lib/gates/bulk.ts
git commit -m "refactor: migrate gates/bulk from Drizzle to Supabase client"
```

---

### Task 5: Migrate `payments/activate-if-paid.ts` (transaction helper → Supabase)

**Files:**
- Modify: `src/lib/payments/activate-if-paid.ts`

- [ ] **Step 1: Refactor function signature**

This file exports a function that takes a Drizzle `tx` parameter (transaction context). It's called from within Drizzle transactions in other files. Since we're removing all transactions, this function needs to accept a Supabase client instead.

Change the function to accept a Supabase client parameter and use `.from().update()` calls instead of `tx.update()`.

Remove Drizzle imports. The function should use the passed-in Supabase client (not create its own).

- [ ] **Step 2: Verify build**

Note: this will temporarily break callers (applications/actions.ts, payments/actions.ts) — they'll be fixed in Tasks 8-9.

```bash
npx tsc --noEmit 2>&1 | grep -c "error TS"
```

- [ ] **Step 3: Commit**

```bash
git add src/lib/payments/activate-if-paid.ts
git commit -m "refactor: migrate activate-if-paid from Drizzle tx to Supabase client"
```

---

### Task 6: Migrate 4 cron routes (raw SQL → Supabase)

**Files:**
- Modify: `src/app/api/cron/draft-cleanup/route.ts`
- Modify: `src/app/api/cron/stale-bookings/route.ts`
- Modify: `src/app/api/cron/token-expiry/route.ts`
- Modify: `src/app/api/cron/webhook-alerts/route.ts`

- [ ] **Step 1: Migrate draft-cleanup**

Uses `db.execute<{ id: string; user_id: string }>(sql\`DELETE ... RETURNING ...\`)`. Replace with:
```typescript
const admin = createServiceClient();
const { data: deleted, error } = await admin
  .from("applications")
  .delete()
  .eq("status", "draft")
  .lt("created_at", cutoffDate)
  .select("id, user_id");
```

- [ ] **Step 2: Migrate stale-bookings**

Uses `db.transaction` with raw SQL SELECT + Drizzle UPDATE. Replace with sequential Supabase calls:
1. `admin.from("interview_bookings").select().lt("expires_at", now)` — find expired
2. `admin.from("interview_bookings").update({ status: "expired" }).in("id", expiredIds)` — update them
3. `admin.from("applications").update({ status: "applied" }).in("id", applicationIds)` — reset applications

- [ ] **Step 3: Migrate token-expiry**

Uses `db.execute` for SELECT and UPDATE with dynamic SQL template. Read the full query, convert to Supabase `.from().select().filter()` for the SELECT and `.from().update()` for the UPDATE.

- [ ] **Step 4: Migrate webhook-alerts**

Uses `db.execute` with an aggregation query. Read the full SQL — if it's a simple GROUP BY, convert to Supabase. If it needs a CTE or window function, create an RPC.

- [ ] **Step 5: Verify build + tests**

```bash
npx tsc --noEmit 2>&1 | head -20
pnpm test 2>&1 | tail -5
```

- [ ] **Step 6: Commit**

```bash
git add src/app/api/cron/
git commit -m "refactor: migrate 4 cron routes from Drizzle to Supabase client"
```

---

### Task 7: Migrate `fee-calculator.ts` (1 transaction → sequential)

**Files:**
- Modify: `src/lib/services/fee-calculator.ts`

- [ ] **Step 1: Replace transaction with sequential calls**

Remove Drizzle imports. Add `createServiceClient`.

The transaction does:
1. Insert into `fee_assignments`
2. Insert into `discounts_applied` (if discount)
3. Raw SQL: `UPDATE discount_codes SET current_uses = current_uses + 1`

Replace with:
```typescript
const admin = createServiceClient();
const { error: e1 } = await admin.from("fee_assignments").insert({...});
if (e1) throw new Error(`Failed to insert fee assignment: ${e1.message}`);

if (discountCodeId) {
  const { error: e2 } = await admin.from("discounts_applied").insert({...});
  if (e2) throw new Error(`Failed to insert discount: ${e2.message}`);

  const { error: e3 } = await admin.rpc("increment_discount_uses", { discount_id: discountCodeId });
  if (e3) throw new Error(`Failed to increment discount uses: ${e3.message}`);
}
```

Note: the `UPDATE ... SET current_uses = current_uses + 1` needs an RPC since Supabase can't do relative updates. Create a small migration with `increment_discount_uses(discount_id UUID)` function, or use `.rpc('execute_sql', ...)` — but simpler to just use a `.select()` then `.update()` with the new value.

Alternative without RPC:
```typescript
const { data: code } = await admin.from("discount_codes").select("current_uses").eq("id", discountCodeId).single();
await admin.from("discount_codes").update({ current_uses: (code?.current_uses ?? 0) + 1 }).eq("id", discountCodeId);
```

- [ ] **Step 2: Verify build + tests**

```bash
npx tsc --noEmit 2>&1 | head -20
pnpm test 2>&1 | tail -5
```

- [ ] **Step 3: Commit**

```bash
git add src/lib/services/fee-calculator.ts
git commit -m "refactor: migrate fee-calculator from Drizzle to Supabase client"
```

---

### Task 8: Migrate `applications/actions.ts` (6 transactions → sequential)

**Files:**
- Modify: `src/app/(portal)/admin/applications/actions.ts`

- [ ] **Step 1: Replace imports**

Remove:
```typescript
import { eq, sql } from "drizzle-orm";
import { db } from "@/lib/drizzle";
import { applicationAuditLogs, applications, interviewBookings, profiles } from "@/lib/drizzle/schema/schema";
```

Add:
```typescript
import { createServiceClient } from "@/lib/supabase/server";
```

- [ ] **Step 2: Migrate all 6 transactions**

Each transaction follows the same pattern:
1. `tx.update(applications).set({...}).where(eq(applications.id, id))` → `admin.from("applications").update({...}).eq("id", id)`
2. `tx.update(profiles).set({...}).where(eq(profiles.id, userId))` → `admin.from("profiles").update({...}).eq("id", userId)`
3. `tx.insert(applicationAuditLogs).values({...})` → `admin.from("application_audit_logs").insert({...})`
4. `tx.execute(sql\`SELECT get_next_interviewer()...\`)` → `admin.rpc("get_next_interviewer")`
5. `tx.execute(sql\`SELECT count(*)...\`)` → `admin.from(...).select("*", { count: "exact", head: true })`

Convert each transaction block to sequential calls with error checking between steps. Preserve all the business logic around each transaction (validation, email sending, etc.).

Also update the call to `activateIfFullyPaid()` — pass the Supabase client instead of the Drizzle `tx`.

- [ ] **Step 3: Verify build**

```bash
npx tsc --noEmit 2>&1 | head -20
```

- [ ] **Step 4: Commit**

```bash
git add "src/app/(portal)/admin/applications/actions.ts"
git commit -m "refactor: migrate application actions from Drizzle to Supabase client"
```

---

### Task 9: Migrate `payments/actions.ts` (2 transactions → sequential)

**Files:**
- Modify: `src/app/(portal)/admin/payments/actions.ts`

- [ ] **Step 1: Replace imports and migrate transactions**

Remove Drizzle imports. Add `createServiceClient`.

Two transactions to convert:
1. **Record manual payment:** Insert into `payments` + `dues_payments` + update profile
2. **Process refund:** Update `payments` status + update `dues_payments` + recalculate

Convert each to sequential Supabase calls. Also update call to `activateIfFullyPaid()` to pass Supabase client.

- [ ] **Step 2: Verify build + tests**

```bash
npx tsc --noEmit 2>&1 | head -20
pnpm test 2>&1 | tail -5
```

- [ ] **Step 3: Commit**

```bash
git add "src/app/(portal)/admin/payments/actions.ts"
git commit -m "refactor: migrate payment actions from Drizzle to Supabase client"
```

---

### Task 10: Migrate `givebutter.ts` (3 transactions → sequential)

**Files:**
- Modify: `src/lib/webhooks/givebutter.ts`

- [ ] **Step 1: Replace imports**

Remove all Drizzle imports. Add `createServiceClient`.

- [ ] **Step 2: Migrate 3 transactions**

Most complex file. Three transaction blocks:

1. **Link dues payment** (~lines 134-230): Find or create dues_payment, link to user. Has upsert logic with `ON CONFLICT` via raw SQL. Convert to:
   - `admin.from("dues_payments").select().eq("ticket_id", ...)` to check existence
   - `admin.from("dues_payments").update().eq("id", ...)` to link
   - `admin.from("dues_payments").insert()` to create

2. **Record payment** (~lines 302-450): Insert payment record + dues payments. Convert `db.insert(payments).values({...})` to `admin.from("payments").insert({...})`.

3. **Process refund** (~lines 642-700): Update payment status. Raw SQL query becomes Supabase `.from().select().eq()`.

Preserve all idempotency checks and conditional logic around each transaction.

- [ ] **Step 3: Verify build + tests**

```bash
npx tsc --noEmit 2>&1 | head -20
pnpm test 2>&1 | tail -5
```

- [ ] **Step 4: Commit**

```bash
git add src/lib/webhooks/givebutter.ts
git commit -m "refactor: migrate givebutter webhook from Drizzle to Supabase client"
```

---

### Task 11: Delete Drizzle infrastructure

**Files:**
- Delete: `src/lib/drizzle/schema/schema.ts` (3,757 lines)
- Delete: `src/lib/drizzle/schema/relations.ts` (892 lines)
- Delete: `src/lib/drizzle/index.ts` (28 lines)
- Delete: `drizzle.config.ts`
- Delete: `.claude/skills/db-regen/SKILL.md`
- Modify: `package.json` — remove `drizzle-orm`, `drizzle-kit`, `db:pull`, `db:studio` scripts

- [ ] **Step 1: Verify zero Drizzle imports remain**

```bash
grep -rn "from.*@/lib/drizzle\|from.*drizzle-orm" src/ --include="*.ts" --include="*.tsx" | grep -v node_modules
```

Expected: 0 results. If any remain, fix them first.

- [ ] **Step 2: Delete Drizzle files**

```bash
rm -rf src/lib/drizzle
rm -f drizzle.config.ts
rm -f .claude/skills/db-regen/SKILL.md
rmdir .claude/skills/db-regen 2>/dev/null
```

- [ ] **Step 3: Remove deps and scripts from package.json**

Remove from `dependencies`: `drizzle-orm`
Remove from `devDependencies`: `drizzle-kit`
Remove scripts: `db:pull`, `db:studio`

- [ ] **Step 4: Reinstall deps**

```bash
pnpm install
```

- [ ] **Step 5: Verify build + tests**

```bash
npx tsc --noEmit 2>&1 | head -20
pnpm test 2>&1 | tail -5
```

- [ ] **Step 6: Commit**

```bash
git add -A
git commit -m "chore: remove Drizzle ORM infrastructure (4,700 lines)"
```

---

### Task 12: Update documentation

**Files:**
- Modify: `CLAUDE.md`

- [ ] **Step 1: Update Database section in CLAUDE.md**

Remove or update these references:
- Remove: "**Drizzle** (`db` from `@/lib/drizzle`): Complex joins, lateral joins, aggregations. Bypasses RLS — use only in admin/server with auth checks."
- Remove: "**After migrations:** Run `pnpm db:types` then `pnpm db:pull`..." and the post-pull fix steps
- Update: Database section to say Supabase client is used for all queries, `createServiceClient()` for admin/server contexts that bypass RLS
- Remove any other Drizzle references

- [ ] **Step 2: Commit**

```bash
git add CLAUDE.md
git commit -m "docs: update CLAUDE.md to remove Drizzle references"
```

---

### Task 13: Final verification

- [ ] **Step 1: Full test suite**

```bash
pnpm test 2>&1 | tail -10
```

Expected: all tests pass.

- [ ] **Step 2: Type check**

```bash
npx tsc --noEmit
```

Expected: 0 errors.

- [ ] **Step 3: Lint**

```bash
npx biome check src/
```

Expected: 0 errors (warnings OK).

- [ ] **Step 4: Verify no Drizzle remnants**

```bash
grep -rn "drizzle" src/ --include="*.ts" --include="*.tsx" | grep -v node_modules
grep -rn "drizzle" package.json
ls src/lib/drizzle 2>/dev/null && echo "FAIL: drizzle dir exists" || echo "OK: drizzle dir gone"
```

Expected: 0 results for all.

- [ ] **Step 5: Push**

```bash
git push
```
