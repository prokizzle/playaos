# Drizzle Migration Design

## Goal

Migrate complex Supabase queries to Drizzle ORM across the admin app to:

1. **Fix transaction safety gaps** — wrap multi-write operations in atomic transactions
2. **Reduce query round-trips** — replace sequential queries + client-side joins with SQL joins
3. **Standardize on Drizzle** — make Drizzle the default for server-side queries, keeping Supabase JS for auth, real-time, and RLS-protected member reads

---

## Architecture

Drizzle lives alongside Supabase JS. The division:

| Layer | Tool | When |
|-------|------|------|
| Auth, RLS-aware reads, real-time | Supabase JS | User-facing queries where RLS matters |
| Multi-write transactions | Drizzle `db.transaction()` | Any operation touching 2+ tables atomically |
| Complex reads (JOINs, LATERAL, aggregations) | Drizzle `db.execute(sql)` | Replacing multi-query + client-side join patterns |
| Simple server-side CRUD | Drizzle query builder | Server actions/API routes where RLS isn't needed |

### What stays on Supabase JS

- `supabase.auth.*` — no alternative
- Real-time subscriptions (`useRealtimeShifts`) — Drizzle has no real-time
- RLS-protected member reads — queries where the user should only see their own data
- Storage (profile photos, signed PDFs) — Supabase Storage API
- Mobile app (`wafflecamp-mobile/`) — no direct DB access

### Query style

- **Drizzle query builder** for simple selects, inserts, updates, upserts
- **`db.execute(sql`...`)`** for LATERAL joins, window functions, complex aggregations
- **Always** add manual auth checks since Drizzle bypasses RLS

### File organization

Drizzle queries live in domain-specific files under `src/lib/queries/` alongside existing Supabase query files. No separate `drizzle/queries/` directory.

---

## Phase 1: Transaction Safety (Highest Risk)

### 1a. Givebutter Webhooks

**File**: `src/lib/webhooks/givebutter.ts`
**Also**: `src/lib/services/scholarship-sync.ts`

**Current risk**: 10+ sequential Supabase calls per webhook with no atomicity. Concurrent webhooks can:
- Create duplicate `dues_payments` (placeholder race)
- Double-increment discount code usage
- Leave partial state if any call fails mid-flow

**Migration**:

Refactor each handler (`processGivebutterTicket`, `processGivebutterPayment`, `processRefund`) into a Drizzle transaction:

```ts
await db.transaction(async (tx) => {
  // Find or create payment — ON CONFLICT handles dedup
  const payment = await tx.insert(payments)
    .values({...})
    .onConflictDoUpdate({...})
    .returning();

  for (const lineItem of lineItems) {
    // SELECT FOR UPDATE SKIP LOCKED prevents two webhooks
    // from processing the same dues_payment row
    const existing = await tx.execute(sql`
      SELECT * FROM dues_payments
      WHERE ticket_id = ${lineItem.ticketId}
      FOR UPDATE SKIP LOCKED
    `);
    // ... insert/update/claim placeholder within same tx
  }

  // Scholarship + discount updates within same tx
  // Webhook log update within same tx
});
// Notifications (email, push) fire AFTER tx commits
```

**Key patterns**:
- `SELECT ... FOR UPDATE SKIP LOCKED` prevents concurrent webhook races
- Side effects (emails, push) happen after the transaction commits, never inside
- Webhook log records success/failure after tx outcome is known

### 1b. Fee Assignment

**File**: `src/lib/services/fee-calculator.ts` — `updateUserFees`

**Current risk**: Upsert fee → check discount → insert discount → increment usage has no atomicity. Concurrent calls can double-apply discounts.

**Migration**:

```ts
await db.transaction(async (tx) => {
  await tx.insert(feeAssignments)
    .values({...})
    .onConflictDoUpdate({...});

  if (discountCodeId) {
    // ON CONFLICT DO NOTHING — idempotent, eliminates race
    const inserted = await tx.insert(discountsApplied)
      .values({ userId, discountCodeId, year })
      .onConflictDoNothing()
      .returning();

    if (inserted.length > 0) {
      await tx.execute(sql`
        UPDATE discount_codes SET times_used = times_used + 1
        WHERE id = ${discountCodeId}
      `);
    }
  }
});
```

**Prerequisite**: Ensure `discounts_applied` has a unique constraint on `(user_id, discount_code_id, year)`. If not, add via migration.

### 1c. Application Approvals

**File**: `src/app/(portal)/admin/applications/actions.ts`

**Current risk**: Approval updates application + profile in two separate Supabase calls. Capacity check isn't locked — concurrent approvals can exceed the cap.

**Migration** (same pattern for approve, reject, waitlist, sendInterviewInvite):

```ts
await db.transaction(async (tx) => {
  // Lock-aware capacity check (approve only)
  const [{ count }] = await tx.execute(sql`
    SELECT COUNT(*)::int AS count FROM applications
    WHERE year = ${year} AND status = 'approved'
    FOR UPDATE
  `);
  if (count >= capacity) throw new ConflictError('Capacity reached');

  // Atomic: application + profile + audit log
  await tx.update(applications)
    .set({ status: 'approved', decisionMadeAt: new Date() })
    .where(eq(applications.id, appId));

  await tx.update(profiles)
    .set({ status: 'active' })
    .where(eq(profiles.id, userId));

  await tx.insert(auditLogs).values({
    applicationId: appId,
    action: 'approve',
    performedBy: adminId,
  });
});
// Send email + push AFTER tx commits
```

---

## Phase 2: Read Optimization (Performance)

### 2a. Bulk Readiness

**File**: `src/lib/gates/bulk.ts` — `fetchAllMemberReadiness`

**Current state**: 8 sequential queries building 6 in-memory maps, then cross-referencing in `checkAllGates()`.

**Migration**: Collapse into a single query with LEFT JOINs:

```sql
SELECT
  p.id, p.name, p.email, p.role, p.status,
  ds.amount_owed, ds.amount_paid, ds.balance,
  CASE WHEN ws.id IS NOT NULL THEN true ELSE false END AS waiver_signed,
  CASE WHEN rv.id IS NOT NULL THEN true ELSE false END AS has_rv_shelter,
  CASE WHEN gt.id IS NOT NULL THEN true ELSE false END AS google_connected,
  ic.scheduling_type AS interviewer_type
FROM profiles p
LEFT JOIN member_dues_status ds ON ds.user_id = p.id
LEFT JOIN document_signatures ws ON ws.user_id = p.id
  AND ws.document_id IN (SELECT id FROM documents WHERE year = $1 AND type = 'waiver')
LEFT JOIN shelters rv ON rv.leader_id = p.id AND rv.type = 'rv'
LEFT JOIN admin_google_tokens gt ON gt.user_id = p.id
LEFT JOIN interviewer_configs ic ON ic.user_id = p.id
WHERE p.status IN ('active', 'approved')
ORDER BY p.name
```

Gate logic stays in TypeScript but operates on pre-joined rows instead of cross-referencing maps.

**Result**: 8 queries + 6 maps → 1 query.

### 2b. Dashboard Aggregation

**File**: `src/app/api/member/dashboard/route.ts`

Replace multiple sequential queries with a single query using scalar subqueries for counts (pending tasks, unsigned docs, dues balance).

### 2c. Cron Jobs

| File | Current | After |
|------|---------|-------|
| `cron/token-expiry` | 2 queries + map | 1 JOIN query |
| `cron/draft-cleanup` | fetch + delete | `DELETE ... WHERE ... RETURNING` |
| `cron/stale-bookings` | fetch + loop update | `UPDATE ... WHERE` with date filter |
| `cron/webhook-alerts` | fetch + aggregate | Single aggregation query |

### 2d. Email Queries

**Files**: `src/lib/email/send-reminders.ts`, `send-kitchen-briefing.ts`, `resend-contacts.ts`

Replace "fetch all members → filter in JS" with single JOIN queries that return exactly the members who need the email.

---

## Phase 3: Standardize Remaining

Incremental migration of remaining server-side queries. No deadline — migrate files as you touch them.

### Domains and estimated effort

| Domain | Files | Effort | Notes |
|--------|-------|--------|-------|
| Fees/payments | 6 | Medium | Query builder for CRUD, `db.execute` for aggregations |
| Applications/scheduling | 8 | Medium | Booking slot availability is the trickiest |
| Member dashboard/profile | 8 | Light | Mostly simple CRUD |
| Events/shifts/summer camp | 7 | Light-Medium | RSVPs and task signups |
| Shelter/bikes/rideshare | 10 | Light | Straightforward CRUD |
| Email/notifications | 4 | Light | Read-only joins |

### Migration pattern per file

1. Import `db` from `@/lib/drizzle` and relevant schema tables
2. Add auth guard at top if not already present
3. Replace Supabase calls with Drizzle query builder (simple) or `db.execute(sql)` (complex)
4. Remove Supabase client import if no longer used in that file
5. Verify with existing tests or add a comparison test

---

## Verification Strategy

### Phase 1 (transactions)

- Write integration tests that simulate concurrent operations (parallel webhook calls, simultaneous approvals)
- Verify no duplicate `dues_payments`, no over-incremented discount codes, no over-capacity approvals
- Test rollback: force a failure mid-transaction, confirm no partial state

### Phase 2 (reads)

- Compare output of old (multi-query) vs new (single query) for the same input data
- Benchmark query time reduction (bulk readiness should drop from ~8 round-trips to 1)
- Verify existing E2E tests still pass

### Phase 3 (standardize)

- Per-file: run existing tests after migration
- `pnpm run build` — catches type errors
- `npx biome check` — lint pass

---

## Prerequisites

1. **Unique constraint on `discounts_applied`**: Add `(user_id, discount_code_id, year)` unique constraint if missing (needed for Phase 1b idempotent insert)
2. **Drizzle schema up to date**: Run `pnpm db:pull` after any new migrations to keep `schema.ts` current
3. **DATABASE_URL in all environments**: Verify the direct Postgres connection string is set in production/staging (not just local)
