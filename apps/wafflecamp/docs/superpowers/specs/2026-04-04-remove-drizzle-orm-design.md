# Remove Drizzle ORM — Migration Design

**Date:** 2026-04-04
**Status:** Approved
**Linear:** WAFW-254 (part of DB cleanup)

## Problem

Drizzle ORM adds significant maintenance overhead for marginal benefit:
- Every DB migration triggers a multi-step `db:pull` → 6 manual post-pull fixes → Biome format → verify cycle
- 4,700 lines of generated schema code (`schema.ts`, `relations.ts`) that drifts from DB state
- Generated code triggers noisy CodeRabbit/Copilot reviews on every PR (unused params, RLS concerns)
- Type safety is already provided by Supabase's `database.ts` generation (which stays)
- Only 12 files use Drizzle — the other ~200 files use Supabase client directly

## Decision

Remove Drizzle ORM entirely. Replace all `db.*` calls with `supabase.from().*` using `createServiceClient()` for admin/server contexts. Use sequential Supabase calls instead of Drizzle transactions.

### Why not Postgres RPC functions for transactions?

- Would move ~200 lines of TypeScript business logic into PL/pgSQL
- Harder to debug, test, and read
- Every logic change requires a new migration
- Logic includes conditional email sending, analytics, error formatting — doesn't belong in SQL
- Zero existing RPC-based business logic patterns in codebase

### Why sequential calls are safe here

- All transaction sites are admin-only or webhook-only — not high-concurrency
- Transaction shapes are: update row A + update row B + insert audit log
- If audit log insert fails after status update, state is still correct
- Givebutter webhook handler has idempotency checks built in
- Partial failures are detectable and recoverable

## Scope

### Files to Migrate (12)

**Tier 1 — Simple swaps (5 files):**

| File | Current Pattern | Migration |
|------|----------------|-----------|
| `payments/page.tsx` | Drizzle lateral join with aliased table | `admin.from("dues_payments").select("*, profiles!user_id(...), payments(...)")` |
| `contacts/actions.ts` | Drizzle count/filter queries | `admin.from("google_contact_sync").select()` chains |
| `contacts/route.ts` | Drizzle `sql` ILIKE | `admin.from("profiles").ilike("phone", pattern)` |
| `gates/bulk.ts` | Raw SQL with dynamic filters | `admin.from().select().in()` chain |
| `payments/activate-if-paid.ts` | Drizzle types + transaction helper | Refactor to use service client |

**Tier 2 — Cron jobs with raw SQL (4 files):**

| File | Current Pattern | Migration |
|------|----------------|-----------|
| `cron/draft-cleanup` | DELETE with RETURNING | `admin.from("applications").delete().eq(...).select()` |
| `cron/stale-bookings` | Transaction: SELECT + UPDATE | Sequential service client calls |
| `cron/token-expiry` | SELECT expired + UPDATE tokens | Sequential service client calls |
| `cron/webhook-alerts` | Aggregation query | Rewrite as `.select()` with filters or simple RPC |

**Tier 3 — Transaction replacements (3 files + fee-calculator):**

| File | Transactions | Migration |
|------|-------------|-----------|
| `applications/actions.ts` | 6 transactions (approve, reject, waitlist, interview complete, interview schedule, send invite) | Sequential service client calls with error checking between steps |
| `payments/actions.ts` | 2 transactions (record manual payment, process refund) | Sequential service client calls |
| `givebutter.ts` | 3 transactions (link dues, record payment, process refund) | Sequential calls with idempotency preserved |
| `fee-calculator.ts` | 1 transaction (apply discount code) | Sequential service client calls |

### Service Client Pattern

```typescript
// BEFORE (Drizzle transaction)
await db.transaction(async (tx) => {
  await tx.update(applications).set({ status: "approved" }).where(eq(applications.id, id));
  await tx.update(profiles).set({ status: "active" }).where(eq(profiles.id, userId));
  await tx.insert(applicationAuditLogs).values({ applicationId: id, action: "approved" });
});

// AFTER (sequential Supabase calls)
const admin = createServiceClient();
const { error: e1 } = await admin.from("applications").update({ status: "approved" }).eq("id", id);
if (e1) throw new Error(`Failed to update application: ${e1.message}`);

const { error: e2 } = await admin.from("profiles").update({ status: "active" }).eq("id", userId);
if (e2) throw new Error(`Failed to update profile: ${e2.message}`);

const { error: e3 } = await admin.from("application_audit_logs").insert({ application_id: id, action: "approved" });
if (e3) throw new Error(`Failed to insert audit log: ${e3.message}`);
```

### Cleanup After Migration

Delete:
- `src/lib/drizzle/` (schema.ts, relations.ts, index.ts) — 4,700 lines
- `drizzle.config.ts`
- `drizzle-orm` + `drizzle-kit` from package.json
- `db:pull` and `db:studio` scripts from package.json
- `.claude/skills/db-regen/SKILL.md`

Update:
- `CLAUDE.md` — remove Drizzle references, update Database section

## Success Criteria

- [ ] All 12 files migrated to Supabase client
- [ ] Zero imports from `@/lib/drizzle` or `drizzle-orm` remain
- [ ] `src/lib/drizzle/` directory deleted
- [ ] `drizzle-orm` and `drizzle-kit` removed from package.json
- [ ] `npx tsc --noEmit` passes
- [ ] `pnpm test` passes (all existing tests)
- [ ] `pnpm run build` passes (Next.js production build)
- [ ] No behavior changes — same data, same error handling, same auth checks
