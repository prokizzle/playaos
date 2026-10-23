# Phase 2 Backfill Runbook

## Pre-flight (~1 day before cutover)

1. Verify Phase 1 is merged and deployed to Vercel `main`.
2. Verify the production `givebutter_active_tier` row exists for `base_dues` and points at the current camp year's Base Dues campaign.
3. Verify `GIVEBUTTER_API_TOKEN` is set in Vercel and available in 1Password.
4. Confirm the target camp year for `BACKFILL_YEAR` (for example, `2026`).
5. Verify `SCHOLARSHIPS_MAINTENANCE_MODE` is unset or empty in production before the cutover window.
6. Drop a Slack message in `#engineering`: "Phase 2 backfill window TOMORROW 09:00 ET. Scholarship CRUD will be paused ~15 min."

## Cutover window

SQL snippets in this runbook use `psql` variable syntax, for example `\set backfill_year 2026` and
`:backfill_year`. If you use another SQL client, replace `:backfill_year` with the literal camp year or that client's
variable syntax before running the query.

1. Set maintenance mode in Vercel Production:
   - `SCHOLARSHIPS_MAINTENANCE_MODE=true`
   - Trigger a redeploy so the env var is active.
2. Wait 30 seconds for in-flight server actions to settle.
3. Verify the guard is active:
   - Visit `https://wafflecamp.com/admin/scholarships`.
   - Confirm the maintenance banner displays.
   - Try creating a scholarship via the form and confirm it shows the maintenance error.
4. Check for already-used or still-assigned local scholarships that will be reconciled against Givebutter state:

   ```sql
   \set backfill_year 2026 -- SET THIS to match BACKFILL_YEAR

   SELECT
     s.id,
     s.user_id,
     s.promo_code,
     s.status,
     s.used_at,
     COUNT(*) OVER (PARTITION BY s.promo_code) AS promo_code_count
   FROM scholarships s
   WHERE s.year = :backfill_year
     AND s.givebutter_discount_code_id IS NULL
     AND s.status IN ('used', 'assigned')
   ORDER BY s.promo_code;
   ```

   If rows are returned, review each `promo_code` in Givebutter before proceeding. The backfill can leave a scholarship `used`, keep it `assigned`, or move it to `expired` if the Givebutter code is inactive and unused. If Givebutter shows `used > 0`, the backfill will keep the scholarship `used`. If Givebutter shows `used = 0`, the backfill will reset that local scholarship to `assigned` because Givebutter is the source of truth after cutover. If that outcome is unacceptable for any row, abort the cutover, leave maintenance mode enabled, and escalate to engineering with the row details and Givebutter code ID.

   To check the Givebutter `used` count:
   - Log in to the Givebutter dashboard.
   - Open the Base Dues campaign for `BACKFILL_YEAR`.
   - Open the campaign's discount codes view.
   - Search for each `promo_code` returned by the query.
   - Compare the Givebutter used count with the local `status` and `used_at` values before continuing.
5. Run the backfill locally with production env vars:

   From the repository root, confirm dependencies are installed:

   ```bash
   pnpm install
   ```

   From a secure operator workstation with encrypted disk enabled, create a temporary
   `scripts/output/.env.backfill` file. This directory is gitignored:

   ```bash
   umask 077
   mkdir -p scripts/output
   trap 'rm -f scripts/output/.env.backfill' EXIT
   cat > scripts/output/.env.backfill <<'EOF'
   SUPABASE_URL=<prod-url>
   SUPABASE_SERVICE_ROLE_KEY=<prod-service-role>
   GIVEBUTTER_API_TOKEN=<prod-token>
   BACKFILL_YEAR=<target-year>
   SCHOLARSHIPS_MAINTENANCE_MODE=true
   EOF
   ```

   Then run the script and remove the temporary env file:

   ```bash
   trap 'rm -f scripts/output/.env.backfill' EXIT
   ENV_FILE=scripts/output/.env.backfill pnpm tsx scripts/backfill-givebutter-scholarship-codes.ts
   status=$?
   rm -f scripts/output/.env.backfill
   trap - EXIT
   test ! -e scripts/output/.env.backfill
   echo "backfill exit status: $status"
   ```

6. Check the script exit status:
   - Exit code `0`: success. Continue to output review and verification.
   - Exit code `1`: script error. Review the terminal output before proceeding.
     - Environmental errors, such as a network timeout, temporary Givebutter API failure, or expired local credentials:
       - Fix the environment issue.
       - Retry the script once with the same `BACKFILL_YEAR`.
       - If the retry also fails with an environmental error, abort the cutover, leave maintenance mode enabled, and escalate to engineering with the error output and environment details.
     - Data integrity errors, such as unexpected row shape, migration mismatch, or script logic error:
       - Abort the cutover immediately.
       - Leave maintenance mode enabled.
       - Follow the rollback procedure.
   - Exit code `2`: conflicts detected. Resolve `scripts/output/conflicts-*.csv`, then re-run.
   - Exit code `3`: duplicate scholarship promo codes detected. Resolve `scripts/output/duplicates-*.csv`, then re-run.
7. Review script output:
   - `Backfilled: N` should match the expected count of unlinked existing scholarships.
   - `Duplicate scholarship promo codes detected: D` writes `scripts/output/duplicates-*.csv`. Resolve duplicate local scholarship promo codes before re-running.
   - `Orphaned: K` writes `scripts/output/orphans-*.csv`. For each row, decide whether to create the missing code in Givebutter and re-run, or mark the scholarship expired.
   - `Conflicts: M` writes `scripts/output/conflicts-*.csv`. Resolve duplicate Givebutter codes manually, then re-run.
   - For already-used Givebutter codes, `scholarships.used_at` is set to the backfill sync time because the Givebutter discount-code response does not provide the original redemption timestamp. This is accepted audit-trail loss for the cutover after operator sign-off in the cutover notes. If exact redemption timing is required for a specific scholarship, retrieve it from Givebutter transaction history before proceeding and record the correction plan in the cutover notes.
8. Resolve orphans from `scripts/output/orphans-*.csv`:
   - The orphan CSV contains `scholarship_id`, `user_id`, `promo_code`, `year`, and `reason`. Use those values to retrieve the full local scholarship details before creating any remote code:

     ```sql
     \set backfill_year 2026 -- SET THIS to match BACKFILL_YEAR

     SELECT
       s.id,
       s.user_id,
       s.promo_code,
       s.discount_amount,
       s.status,
       s.used_at,
       s.reason,
       s.year
     FROM scholarships s
     WHERE s.id = '<scholarship_id_from_orphans_csv>'
       AND s.year = :backfill_year
       AND s.givebutter_discount_code_id IS NULL;
     ```

   - Treat the local `scholarships` row as the source of truth for whether the code should still be usable. If the local scholarship is `assigned` (not `used` or `expired`) and the award should remain available in the target camp year, create the missing Givebutter discount code in the Base Dues campaign for `year` with `promo_code` as the code, `discount_amount` as the fixed discount amount, and usage limit `1`. Prefer the Givebutter admin UI during cutover so the operator can verify the campaign and code before saving; use the API only if the UI is unavailable and record the created code ID in the cutover notes. Re-run the backfill after creation so the script links the local row to the new Givebutter code.
   - If the award is obsolete, was replaced by another local scholarship, or should not be redeemable in the target camp year, mark it expired locally before re-running:

     ```sql
     \set backfill_year 2026 -- SET THIS to match BACKFILL_YEAR

     UPDATE scholarships
     SET
       status = 'expired',
       updated_at = now()
     WHERE id = '<scholarship_id_from_orphans_csv>'
       AND givebutter_discount_code_id IS NULL
       AND year = :backfill_year;
     ```

   - Do not delete local scholarship rows during cutover. Keep the orphan CSV for audit notes.
9. Resolve conflicts from `scripts/output/conflicts-*.csv`:
   - Treat the local scholarship row as the source of truth for which `promo_code` belongs to a scholarship. Givebutter is the source of truth for remote redemption counts and whether a remote code is already used.
   - The conflict CSV contains `scholarship_id`, `promo_code`, and `matched_gb_ids`. Retrieve the local row before choosing which remote Givebutter code to keep:

     ```sql
     \set backfill_year 2026 -- SET THIS to match BACKFILL_YEAR

     SELECT
       s.id,
       s.user_id,
       s.promo_code,
       s.discount_amount,
       s.status,
       s.used_at,
       s.reason,
       s.year
     FROM scholarships s
     WHERE s.id = '<scholarship_id_from_conflicts_csv>'
       AND s.year = :backfill_year
       AND s.givebutter_discount_code_id IS NULL;
     ```

   - Keep the Givebutter code that matches the local scholarship's campaign/year, fixed discount amount, and intended usage limit. If more than one remote code matches, keep the code with the highest `used` count because it preserves redemption history.
   - Disable or rename duplicate Givebutter codes that should not be used before re-running. Do not merge local scholarship rows. Do not point two local scholarships at the same Givebutter discount code.
   - If the conflict is caused by duplicate local `promo_code` values, resolve those rows first using `scripts/output/duplicates-*.csv`, then re-run the backfill.
10. Re-run the script once after any orphan/conflict fixes. The script is idempotent and only updates rows for `BACKFILL_YEAR` where `givebutter_discount_code_id IS NULL`.
11. Verify production state:

   ```sql
   \set backfill_year 2026 -- SET THIS to match BACKFILL_YEAR

   SELECT count(*)
   FROM scholarships
   WHERE givebutter_discount_code_id IS NULL
     AND status IN ('assigned', 'used')
     AND year = :backfill_year;
   ```

   Expected: `0` for assigned and used scholarships in the backfill year. Expired scholarships may legitimately have NULL `givebutter_discount_code_id` after orphan resolution. If not zero, review the orphan CSV and re-run after resolving the rows.
12. Spot-check a few updated rows:

   ```sql
   SELECT
     id,
     promo_code,
     givebutter_discount_code_id,
     givebutter_active,
     givebutter_used,
     givebutter_last_synced_at
   FROM scholarships
   WHERE givebutter_discount_code_id IS NOT NULL
   ORDER BY givebutter_last_synced_at DESC
   LIMIT 10;
   ```

13. Deploy Phase 3 cutover:
   - Merge the Phase 3 PR to `main`.
   - Wait for the Vercel production deployment for `main` to succeed.
   - Verify the Phase 3 cutover migration that drops legacy `discount_codes` / `discounts_applied` tables appears in production migration history (exact filename depends on stack order; look for `drop_legacy_discount_tables`):
     ```bash
     supabase migration list --linked
     ```
   - If that migration is missing, keep maintenance mode enabled and escalate to the migration owner. Do not remove maintenance mode until the approved Supabase deployment path has applied it.
14. Remove maintenance mode:
    - Delete `SCHOLARSHIPS_MAINTENANCE_MODE` in Vercel, or set it empty.
    - Trigger a redeploy.
15. Confirm normal writes work by creating a test scholarship via the admin UI, then clean it up.

## Rollback

If the backfill discovers a critical issue:

1. Drop a Slack message: "Phase 2 backfill aborted; scholarships remain in maintenance mode while we investigate."
2. Leave `SCHOLARSHIPS_MAINTENANCE_MODE=true` in place.
3. Keep the generated `scripts/output/*.csv` files locally for triage. They are gitignored.
4. No destructive rollback is required: the script only fills `givebutter_discount_code_id` and the `givebutter_*` snapshot columns on currently unlinked rows.
5. Investigate orphans/conflicts, fix the source data, and re-run the script.
6. Once the verification query returns `0`, continue the cutover from "Deploy Phase 3."

## Success criteria

- All non-expired scholarships in the backfill year have `givebutter_discount_code_id` populated.
- `givebutter_active`, `givebutter_used`, and `givebutter_last_synced_at` are set for backfilled scholarships.
- Orphan CSV rows are triaged.
- Conflict CSV is empty.
- Admin can create and clean up a test scholarship after maintenance mode is disabled.
