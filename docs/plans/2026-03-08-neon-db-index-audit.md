# Neon DB Index Audit Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Fix database index issues found during audit: drop 3 redundant indexes, add ~44 missing FK indexes, and delete 4 stale preview branches.

**Architecture:** Two SQL migrations — one to drop duplicate indexes (write performance), one to add missing FK indexes (read performance on joins). Branch cleanup via Neon MCP. No app code changes required; `pnpm db:pull` regenerates schema after migration.

**Tech Stack:** Neon Postgres, Drizzle ORM, `migrations/*.sql` convention (sequential: `008-*`)

---

## Context

From the audit, the issues are:

**Duplicate indexes (hurts write performance):**
- `profiles.idx_profiles_referral_code` — already covered by unique constraint `profiles_referral_code_key`
- `applications.idx_applications_draft` (user_id) — exact duplicate of `idx_applications_user`
- `payments.idx_payments_transaction` — already covered by unique constraint `payments_givebutter_transaction_id_key`

**Missing FK indexes (causes seq scans on joins as data grows):**
44 FK columns across 25+ tables have no index. Listed in Task 2.

**Stale preview branches:**
- `br-bitter-bread-a4705yi1` — preview/fix/vercel-env-neon-migration (Mar 7)
- `br-late-union-a4ephvq9` — preview/feat/management-console-phase1 (Mar 7)
- `br-noisy-boat-a4kpapc0` — preview/fix/camp-login-bug (Mar 8, old)
- `br-spring-darkness-a4pzf4su` — preview/fix/login-signup-links (Mar 8, old)

---

### Task 1: Drop duplicate indexes

**Files:**
- Create: `migrations/008-drop-duplicate-indexes.sql`

**Step 1: Create the migration file**

```sql
-- migrations/008-drop-duplicate-indexes.sql
-- Drop indexes that duplicate existing unique constraint indexes.
-- Unique constraints in Postgres automatically create a backing index,
-- so an additional explicit index on the same column is redundant.

-- profiles.referral_code: covered by profiles_referral_code_key (unique constraint)
DROP INDEX CONCURRENTLY IF EXISTS idx_profiles_referral_code;

-- applications.user_id: idx_applications_draft is identical to idx_applications_user
DROP INDEX CONCURRENTLY IF EXISTS idx_applications_draft;

-- payments.givebutter_transaction_id: covered by payments_givebutter_transaction_id_key (unique constraint)
DROP INDEX CONCURRENTLY IF EXISTS idx_payments_transaction;
```

**Step 2: Apply the migration against the Neon main branch**

Use the Neon MCP `run_sql` tool, project `cold-forest-37529452`, database `neondb`, and run each statement. (Or apply via `psql` using `NEON_DATABASE_URL_UNPOOLED` — DROP INDEX CONCURRENTLY requires a non-pooled connection.)

```bash
psql "$NEON_DATABASE_URL_UNPOOLED" -f migrations/008-drop-duplicate-indexes.sql
```

Expected: `DROP INDEX` × 3 with no errors.

**Step 3: Verify indexes are gone**

```sql
SELECT indexname FROM pg_indexes
WHERE tablename IN ('profiles', 'applications', 'payments')
  AND indexname IN ('idx_profiles_referral_code', 'idx_applications_draft', 'idx_payments_transaction');
```

Expected: 0 rows.

**Step 4: Commit**

```bash
git add migrations/008-drop-duplicate-indexes.sql
git commit -m "perf(db): drop 3 redundant indexes duplicating unique constraints"
```

---

### Task 2: Add missing FK indexes

**Files:**
- Create: `migrations/009-add-missing-fk-indexes.sql`

**Step 1: Create the migration file**

```sql
-- migrations/009-add-missing-fk-indexes.sql
-- Add indexes on FK columns that were missing, preventing seq scans on JOINs.
-- Using CONCURRENTLY to avoid locking tables during index creation.
-- Grouped by table for readability.

-- applications
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_applications_reviewed_by ON applications(reviewed_by_user_id);
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_applications_decision_by ON applications(decision_made_by_user_id);

-- bike_inventory
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_bike_inventory_current_renter ON bike_inventory(current_renter_id);
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_bike_inventory_owner ON bike_inventory(owner_id);

-- bike_rentals
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_bike_rentals_bike ON bike_rentals(bike_id);
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_bike_rentals_type ON bike_rentals(type_id);
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_bike_rentals_waiver_doc ON bike_rentals(waiver_document_id);
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_bike_rentals_checked_out_by ON bike_rentals(checked_out_by);
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_bike_rentals_returned_to ON bike_rentals(returned_to);

-- budget_items
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_budget_items_vendor ON budget_items(vendor_id);

-- camp_years
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_camp_years_rolled_from ON camp_years(rolled_from_year);

-- caravans
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_caravans_created_by ON caravans(created_by);

-- chat_group_invitations
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_chat_group_invitations_invited_by ON chat_group_invitations(invited_by_user_id);

-- checklist_items
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_checklist_items_category ON checklist_items(category_id);

-- discounts_applied
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_discounts_applied_by ON discounts_applied(applied_by);

-- dues_payments
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_dues_payments_paid_by ON dues_payments(paid_by_user_id);

-- email_broadcasts
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_email_broadcasts_sent_by ON email_broadcasts(sent_by);

-- email_filter_presets
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_email_filter_presets_created_by ON email_filter_presets(created_by);

-- email_logs
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_email_logs_broadcast ON email_logs(broadcast_id);

-- email_templates
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_email_templates_updated_by ON email_templates(updated_by);

-- fee_assignments
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_fee_assignments_fee_tier ON fee_assignments(fee_tier_id);
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_fee_assignments_assigned_by ON fee_assignments(assigned_by);

-- interview_bookings
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_interview_bookings_booking_link ON interview_bookings(booking_link_id);

-- inventory_audit_logs
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_inventory_audit_logs_audited_by ON inventory_audit_logs(audited_by);

-- inventory_items
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_inventory_items_audited_by ON inventory_items(audited_by);

-- inventory_transactions
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_inventory_transactions_performed_by ON inventory_transactions(performed_by);

-- kitchen_daily_notes
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_kitchen_daily_notes_created_by ON kitchen_daily_notes(created_by);

-- listing_replies
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_listing_replies_listing ON listing_replies(listing_id);

-- meeting_rsvps
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_meeting_rsvps_date_option ON meeting_rsvps(date_option_id);

-- meetings
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_meetings_created_by ON meetings(created_by);

-- member_custom_checklist_items
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_member_custom_checklist_items_category ON member_custom_checklist_items(category_id);

-- member_custom_packing_items
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_member_custom_packing_items_category ON member_custom_packing_items(category_id);

-- member_tag_assignments
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_member_tag_assignments_assigned_by ON member_tag_assignments(assigned_by);

-- members_backup
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_members_backup_fee_tier ON members_backup(fee_tier_id);
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_members_backup_discount_code ON members_backup(discount_code_id);

-- menu_items
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_menu_items_created_by ON menu_items(created_by);

-- org_content
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_org_content_updated_by ON org_content(updated_by);

-- packing_list_items
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_packing_list_items_category ON packing_list_items(category_id);

-- pricing_windows
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_pricing_windows_fee_tier ON pricing_windows(fee_tier_id);

-- rideshare_requests
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_rideshare_requests_matched_offer ON rideshare_requests(matched_offer_id);

-- shift_signups
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_shift_signups_signed_up_by ON shift_signups(signed_up_by_user_id);

-- shifts
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_shifts_shift_type ON shifts(shift_type_id);

-- task_comments
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_task_comments_user ON task_comments(user_id);

-- tasks
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_tasks_completed_by ON tasks(completed_by);
```

**Step 2: Apply the migration**

`CREATE INDEX CONCURRENTLY` cannot run inside a transaction block. Apply statements individually or use psql with `--single-transaction` disabled (default). The `NEON_DATABASE_URL_UNPOOLED` is required (pooled connections don't support CONCURRENTLY in some modes):

```bash
psql "$NEON_DATABASE_URL_UNPOOLED" -f migrations/009-add-missing-fk-indexes.sql
```

Expected: `CREATE INDEX` × 40 with no errors.

**Step 3: Verify index count increased**

```sql
SELECT count(*) FROM pg_indexes WHERE schemaname = 'public';
```

Expected: previous count + 40 (approximately).

**Step 4: Spot-check a few key indexes exist**

```sql
SELECT indexname, tablename FROM pg_indexes
WHERE indexname IN (
  'idx_shift_signups_signed_up_by',
  'idx_shifts_shift_type',
  'idx_task_comments_user',
  'idx_email_logs_broadcast'
);
```

Expected: 4 rows.

**Step 5: Regenerate Drizzle schema**

```bash
pnpm db:pull
```

Then apply the standard post-pull fixes per CLAUDE.md:
1. Replace `unknown("search_vector")` with `tsvector("search_vector")`, remove tsvector TODO
2. Fix `.default(')` → `.default('')`

**Step 6: Commit**

```bash
git add migrations/009-add-missing-fk-indexes.sql src/lib/drizzle/schema/schema.ts
git commit -m "perf(db): add 40 missing FK indexes to prevent sequential scans on joins"
```

---

### Task 3: Delete stale preview branches

These branches are merged and their preview deployments are stale. Delete via Neon MCP.

**Branches to delete:**

| Branch ID | Name | Age |
|-----------|------|-----|
| `br-bitter-bread-a4705yi1` | preview/fix/vercel-env-neon-migration | Mar 7 |
| `br-late-union-a4ephvq9` | preview/feat/management-console-phase1 | Mar 7 |
| `br-noisy-boat-a4kpapc0` | preview/fix/camp-login-bug | Mar 8 (old) |
| `br-spring-darkness-a4pzf4su` | preview/fix/login-signup-links | Mar 8 (old) |

**Step 1: Confirm branches are safe to delete**

Before deleting, verify each branch has no uncommitted writes vs its parent by checking `written_data_bytes` and confirming the PR is merged on GitHub:

```bash
gh pr list --state merged --limit 20
```

**Step 2: Delete branches via Neon MCP**

Use `mcp__Neon__delete_branch` for each branch ID above with `projectId: cold-forest-37529452`.

**Step 3: Verify**

Use `mcp__Neon__describe_project` to confirm only active preview branches remain.

---

## Verification Checklist

- [ ] `idx_profiles_referral_code` gone from `pg_indexes`
- [ ] `idx_applications_draft` gone from `pg_indexes`
- [ ] `idx_payments_transaction` gone from `pg_indexes`
- [ ] 40 new FK indexes exist in `pg_indexes`
- [ ] `pnpm db:pull` completed cleanly with post-pull fixes applied
- [ ] 4 stale branches deleted
- [ ] `pnpm run build` passes (no schema type errors)
