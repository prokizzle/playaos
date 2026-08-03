-- Cross-tenant leakage in three SQL views, plus a shelters FK that makes member
-- deletion fail. Both were found by review on the schema-extraction PRs (#1661,
-- #1662); neither was introduced there — the extractions only moved the code.
--
-- The correct shapes already exist in this schema. `budget_summary` carries
-- `org_id`; `user_payment_status` carries `org_id` *and* derives its year from
-- the org's active `camp_years` row rather than the server clock. The three
-- views below simply never adopted either pattern.
--
-- Each is `CREATE OR REPLACE` with `org_id` appended last, which Postgres allows
-- without dropping dependents, so no consumer breaks on column reordering.

SET lock_timeout = '2s';
SET statement_timeout = '30s';

-- ── bike_fleet_availability ─────────────────────────────────────────────────
-- `bike_types` and `bike_inventory` are both org-scoped, but the join was only
-- on `type_id`, so one org's inventory counted toward another org's fleet totals
-- whenever two orgs had bike types with the same id lineage. Scoping the join
-- (not just the projection) is the fix — a WHERE clause alone would still let
-- the LEFT JOIN pull foreign rows in before filtering.
CREATE OR REPLACE VIEW public.bike_fleet_availability AS
SELECT bt.id AS type_id,
       bt.name AS type_name,
       bt.daily_rate,
       bt.deposit_amount,
       count(bi.id) FILTER (WHERE bi.status = 'available'::text AND bi.ownership_type = 'camp_owned'::bike_ownership) AS available_count,
       count(bi.id) FILTER (WHERE bi.ownership_type = 'camp_owned'::bike_ownership) AS fleet_count,
       count(bi.id) FILTER (WHERE bi.ownership_type = 'member_stored'::bike_ownership) AS member_stored_count,
       bt.org_id
FROM bike_types bt
LEFT JOIN bike_inventory bi ON bi.type_id = bt.id AND bi.org_id = bt.org_id
WHERE bt.is_active = true
GROUP BY bt.id, bt.name, bt.daily_rate, bt.deposit_amount, bt.org_id;

-- ── interviewer_workload ────────────────────────────────────────────────────
-- The live leak. `getInterviewerWorkload()` reads this through `dbAdmin`, which
-- bypasses RLS, and the calling code carried a comment saying it could not filter
-- by org because the view did not expose one. Every admin therefore saw every
-- org's interviewers. The join is now org-scoped as well, so an application
-- assigned in another org cannot count toward this org's interviewer.
CREATE OR REPLACE VIEW public.interviewer_workload AS
SELECT p.id AS interviewer_id,
       p.name AS interviewer_name,
       count(a.id) FILTER (WHERE a.status = ANY (ARRAY['invite_sent'::text, 'interview_scheduled'::text])) AS pending_interviews,
       count(a.id) FILTER (WHERE a.status = 'interviewed'::text) AS completed_interviews,
       count(a.id) AS total_assigned,
       max(a.reviewed_at) AS last_assigned_at,
       p.org_id
FROM profiles p
LEFT JOIN applications a
       ON a.assigned_interviewer_id = p.id
      AND a.org_id = p.org_id
      AND a.year::numeric = EXTRACT(year FROM CURRENT_DATE)
WHERE p.role = 'admin'::text
GROUP BY p.id, p.name, p.org_id
ORDER BY (count(a.id) FILTER (WHERE a.status = ANY (ARRAY['invite_sent'::text, 'interview_scheduled'::text]))),
         (max(a.reviewed_at)) NULLS FIRST;

-- ── user_payment_breakdown ──────────────────────────────────────────────────
-- Two bugs. Every subquery matched on `user_id` alone across org-scoped tables,
-- and `year` came from `EXTRACT(year FROM now())` — the server clock — rather
-- than the org's active camp year. A camp whose active year differs from the
-- calendar year (before the burn, or after rollover) got figures for a year it
-- is not running. `user_payment_status` already resolves the year correctly via
-- a lateral against `camp_years`; this now does the same.
--
-- fee_tier_id is a plain FK, not composite (org_id, id), so a mismatched tier id
-- would otherwise attribute another org's amount. The join carries an org guard
-- for the same reason the outer predicates do: defence in depth, not a claim
-- that such a row exists today.
CREATE OR REPLACE VIEW public.user_payment_breakdown AS
SELECT p.id AS user_id,
       p.name,
       p.email,
       cy.year,
       COALESCE((SELECT sum(ft.amount) FROM fee_assignments fa
                  JOIN fee_tiers ft ON ft.id = fa.fee_tier_id AND ft.org_id = fa.org_id
                 WHERE fa.user_id = p.id AND fa.org_id = p.org_id
                   AND fa.year = cy.year AND fa.fee_type = 'base'::text), 0::numeric) AS base_dues_owed,
       COALESCE((SELECT sum(ft.amount) FROM fee_assignments fa
                  JOIN fee_tiers ft ON ft.id = fa.fee_tier_id AND ft.org_id = fa.org_id
                 WHERE fa.user_id = p.id AND fa.org_id = p.org_id
                   AND fa.year = cy.year AND fa.fee_type = 'addon'::text), 0::numeric) AS addon_dues_owed,
       COALESCE((SELECT sum(dp.total) FROM dues_payments dp
                  JOIN payments pay ON pay.id = dp.payment_id AND pay.org_id = dp.org_id
                 WHERE dp.user_id = p.id AND dp.org_id = p.org_id
                   AND dp.dues_type = 'base_dues'::dues_type
                   AND pay.payment_status = 'succeeded'::text AND dp.year = cy.year), 0::numeric) AS base_dues_paid,
       COALESCE((SELECT sum(dp.total) FROM dues_payments dp
                  JOIN payments pay ON pay.id = dp.payment_id AND pay.org_id = dp.org_id
                 WHERE dp.user_id = p.id AND dp.org_id = p.org_id
                   AND (dp.dues_type = ANY (ARRAY['rv_30amp'::dues_type, 'rv_50amp'::dues_type]))
                   AND pay.payment_status = 'succeeded'::text AND dp.year = cy.year), 0::numeric) AS rv_dues_paid,
       COALESCE((SELECT sum(dp.total) FROM dues_payments dp
                  JOIN payments pay ON pay.id = dp.payment_id AND pay.org_id = dp.org_id
                 WHERE dp.user_id = p.id AND dp.org_id = p.org_id
                   AND dp.dues_type = 'donation'::dues_type
                   AND pay.payment_status = 'succeeded'::text AND dp.year = cy.year), 0::numeric) AS donations_paid,
       p.org_id
FROM profiles p
LEFT JOIN LATERAL (
  SELECT c.year FROM camp_years c
   WHERE c.org_id = p.org_id AND c.status = 'active'
   ORDER BY c.year DESC LIMIT 1
) cy ON true;

-- ── shelters.owner_user_id ──────────────────────────────────────────────────
-- The FK is ON DELETE SET NULL while the column is NOT NULL, so Postgres cannot
-- perform the action it was told to: deleting a profile that owns a shelter
-- fails with "null value in column owner_user_id violates not-null constraint".
-- `deleteProfile()` clears applications and shift_signups but not shelters, so
-- removing any member who owns one is impossible today.
--
-- Aligning to the FK's declared intent rather than the column's: SET NULL is what
-- the constraint asks for, and it is the least destructive of the options. The
-- shelter and its camper assignments survive with no owner, and an admin can
-- reassign. CASCADE would delete a shelter — and everyone placed in it — as a
-- side effect of removing one member; RESTRICT would block member removal until
-- someone manually dismantles the shelter.
--
-- squawk's ban-drop-not-null warning is about breaking existing clients. Making
-- the Drizzle column nullable turned that from a hope into a compiler check: tsc
-- surfaced the two call sites that assumed an owner always exists (the shelter
-- join-request email and the /api/v1/shelters response mapper), and both are
-- handled in this change. The API response field is now nullable; the create
-- body still requires an owner, because you cannot make an ownerless shelter.
-- squawk-ignore ban-drop-not-null
ALTER TABLE public.shelters ALTER COLUMN owner_user_id DROP NOT NULL;
