-- Add canonical event attribution to operational finance and procurement rows.
-- Existing event_id and year remain nullable during backfill/cutover: historic
-- records keep their year provenance, while event-native writes can omit year.
-- Event-native rows require nullable years; annual writers must supply year explicitly.
-- Composite UNIQUE targets and indexes are required by event-safe foreign keys.
-- Supabase wraps each migration in a transaction, so concurrent index creation
-- and NOT VALID UNIQUE constraints are unavailable. This follows the ADR-128
-- transactional tenant-integrity constraint exception used by adjacent migrations.
-- squawk-ignore-file require-concurrent-index-creation,disallowed-unique-constraint,constraint-missing-not-valid,ban-drop-not-null
SET lock_timeout = '5s';
SET statement_timeout = '30s';

ALTER TABLE public.fee_tiers
  ADD COLUMN event_id uuid,
  ALTER COLUMN year DROP NOT NULL,
  ADD CONSTRAINT fee_tiers_event_same_org_fkey
    FOREIGN KEY (org_id, event_id) REFERENCES public.events (org_id, id) NOT VALID,
  ADD CONSTRAINT fee_tiers_org_event_id_key UNIQUE (org_id, event_id, id),
  ADD CONSTRAINT fee_tiers_event_or_legacy_year_check CHECK (event_id IS NOT NULL OR year IS NOT NULL) NOT VALID;
ALTER TABLE public.fee_tiers DROP CONSTRAINT fee_tiers_org_name_year_key;
CREATE UNIQUE INDEX fee_tiers_legacy_org_name_year_key ON public.fee_tiers (org_id, name, year) WHERE event_id IS NULL;
CREATE UNIQUE INDEX fee_tiers_event_org_name_key ON public.fee_tiers (org_id, event_id, name) WHERE event_id IS NOT NULL;

ALTER TABLE public.dues_collections
  ADD COLUMN event_id uuid,
  ALTER COLUMN camp_year DROP NOT NULL,
  ADD CONSTRAINT dues_collections_event_same_org_fkey
    FOREIGN KEY (org_id, event_id) REFERENCES public.events (org_id, id) NOT VALID,
  ADD CONSTRAINT dues_collections_org_event_id_key UNIQUE (org_id, event_id, id),
  ADD CONSTRAINT dues_collections_event_or_legacy_year_check
    CHECK (event_id IS NOT NULL OR camp_year IS NOT NULL) NOT VALID;
ALTER TABLE public.payments DROP CONSTRAINT payments_dues_collection_id_fkey;
ALTER TABLE public.dues_collections ADD CONSTRAINT dues_collections_org_id_key UNIQUE (org_id, id);
ALTER TABLE public.payments ADD CONSTRAINT payments_dues_collection_same_org_fkey
  FOREIGN KEY (org_id, dues_collection_id) REFERENCES public.dues_collections (org_id, id) NOT VALID;

ALTER TABLE public.dues_payments
  ADD COLUMN event_id uuid,
  ALTER COLUMN year DROP NOT NULL,
  ALTER COLUMN year DROP DEFAULT,
  ADD CONSTRAINT dues_payments_event_same_org_fkey
    FOREIGN KEY (org_id, event_id) REFERENCES public.events (org_id, id) NOT VALID,
  ADD CONSTRAINT dues_payments_event_or_legacy_year_check CHECK (event_id IS NOT NULL OR year IS NOT NULL) NOT VALID,
  ADD CONSTRAINT dues_payments_org_event_fee_tier_fkey
    FOREIGN KEY (org_id, event_id, fee_tier_id) REFERENCES public.fee_tiers (org_id, event_id, id) NOT VALID;

ALTER TABLE public.fee_assignments
  ADD COLUMN event_id uuid,
  ALTER COLUMN year DROP NOT NULL,
  ADD CONSTRAINT fee_assignments_event_same_org_fkey
    FOREIGN KEY (org_id, event_id) REFERENCES public.events (org_id, id) NOT VALID,
  ADD CONSTRAINT fee_assignments_event_participant_fkey
    FOREIGN KEY (org_id, event_id, user_id)
    REFERENCES public.event_participations (org_id, event_id, profile_id) NOT VALID,
  ADD CONSTRAINT fee_assignments_org_event_fee_tier_fkey
    FOREIGN KEY (org_id, event_id, fee_tier_id) REFERENCES public.fee_tiers (org_id, event_id, id) NOT VALID,
  ADD CONSTRAINT fee_assignments_event_or_legacy_year_check CHECK (event_id IS NOT NULL OR year IS NOT NULL) NOT VALID;
ALTER TABLE public.fee_assignments DROP CONSTRAINT fee_assignments_user_type_year_unique;
CREATE UNIQUE INDEX fee_assignments_legacy_user_type_year_key
  ON public.fee_assignments (org_id, user_id, year, fee_type) WHERE event_id IS NULL;
CREATE UNIQUE INDEX fee_assignments_event_user_type_key
  ON public.fee_assignments (org_id, event_id, user_id, fee_type) WHERE event_id IS NOT NULL;

ALTER TABLE public.discounts_applied
  ADD COLUMN event_id uuid,
  ALTER COLUMN year DROP NOT NULL,
  ADD CONSTRAINT discounts_applied_event_same_org_fkey
    FOREIGN KEY (org_id, event_id) REFERENCES public.events (org_id, id) NOT VALID,
  ADD CONSTRAINT discounts_applied_event_participant_fkey
    FOREIGN KEY (org_id, event_id, user_id)
    REFERENCES public.event_participations (org_id, event_id, profile_id) NOT VALID,
  ADD CONSTRAINT discounts_applied_event_or_legacy_year_check CHECK (event_id IS NOT NULL OR year IS NOT NULL) NOT VALID;
ALTER TABLE public.discounts_applied DROP CONSTRAINT discounts_applied_user_id_year_discount_code_id_key;
CREATE UNIQUE INDEX discounts_applied_legacy_user_year_code_key
  ON public.discounts_applied (org_id, user_id, year, discount_code_id) WHERE event_id IS NULL;
CREATE UNIQUE INDEX discounts_applied_event_user_code_key
  ON public.discounts_applied (org_id, event_id, user_id, discount_code_id) WHERE event_id IS NOT NULL;

ALTER TABLE public.discount_codes ADD CONSTRAINT discount_codes_org_id_id_key UNIQUE (org_id, id);
ALTER TABLE public.discount_codes ALTER COLUMN year DROP NOT NULL;
CREATE TABLE public.discount_code_events (
  org_id uuid NOT NULL,
  discount_code_id uuid NOT NULL,
  event_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT discount_code_events_pkey PRIMARY KEY (org_id, event_id, discount_code_id),
  CONSTRAINT discount_code_events_event_same_org_fkey
    FOREIGN KEY (org_id, event_id) REFERENCES public.events (org_id, id) ON DELETE CASCADE,
  CONSTRAINT discount_code_events_code_same_org_fkey
    FOREIGN KEY (org_id, discount_code_id) REFERENCES public.discount_codes (org_id, id) ON DELETE CASCADE
);
ALTER TABLE public.discounts_applied ADD CONSTRAINT discounts_applied_event_eligibility_fkey
  FOREIGN KEY (org_id, event_id, discount_code_id)
  REFERENCES public.discount_code_events (org_id, event_id, discount_code_id) NOT VALID;
ALTER TABLE public.discount_code_events ENABLE ROW LEVEL SECURITY;
CREATE POLICY discount_code_events_select_org ON public.discount_code_events
  FOR SELECT TO authenticated USING (
    cardinality(public.current_profile_ids_in_org(org_id)) > 0
  );

ALTER TABLE public.scholarships
  ADD COLUMN event_id uuid,
  ALTER COLUMN year DROP NOT NULL,
  ADD CONSTRAINT scholarships_event_same_org_fkey
    FOREIGN KEY (org_id, event_id) REFERENCES public.events (org_id, id) NOT VALID,
  ADD CONSTRAINT scholarships_event_participant_fkey
    FOREIGN KEY (org_id, event_id, user_id)
    REFERENCES public.event_participations (org_id, event_id, profile_id) NOT VALID,
  ADD CONSTRAINT scholarships_event_or_legacy_year_check CHECK (event_id IS NOT NULL OR year IS NOT NULL) NOT VALID,
  ADD CONSTRAINT scholarships_event_discount_eligibility_fkey
    FOREIGN KEY (org_id, event_id, discount_code_id)
    REFERENCES public.discount_code_events (org_id, event_id, discount_code_id) NOT VALID;
ALTER TABLE public.scholarships DROP CONSTRAINT unique_scholarship_per_member_year;
CREATE UNIQUE INDEX scholarships_legacy_member_year_key
  ON public.scholarships (org_id, user_id, year) WHERE event_id IS NULL;
CREATE UNIQUE INDEX scholarships_event_member_key
  ON public.scholarships (org_id, event_id, user_id) WHERE event_id IS NOT NULL;

ALTER TABLE public.pricing_windows
  ADD COLUMN event_id uuid,
  ALTER COLUMN year DROP NOT NULL,
  ADD CONSTRAINT pricing_windows_event_same_org_fkey
    FOREIGN KEY (org_id, event_id) REFERENCES public.events (org_id, id) NOT VALID,
  ADD CONSTRAINT pricing_windows_org_event_fee_tier_fkey
    FOREIGN KEY (org_id, event_id, fee_tier_id) REFERENCES public.fee_tiers (org_id, event_id, id) NOT VALID,
  ADD CONSTRAINT pricing_windows_event_or_legacy_year_check CHECK (event_id IS NOT NULL OR year IS NOT NULL) NOT VALID;

ALTER TABLE public.vendors ADD CONSTRAINT vendors_org_id_id_key UNIQUE (org_id, id);
ALTER TABLE public.budget_items
  ADD COLUMN event_id uuid,
  ALTER COLUMN year DROP NOT NULL,
  ALTER COLUMN year DROP DEFAULT,
  ADD CONSTRAINT budget_items_event_same_org_fkey
    FOREIGN KEY (org_id, event_id) REFERENCES public.events (org_id, id) NOT VALID,
  ADD CONSTRAINT budget_items_vendor_same_org_fkey
    FOREIGN KEY (org_id, vendor_id) REFERENCES public.vendors (org_id, id) NOT VALID,
  ADD CONSTRAINT budget_items_event_or_legacy_year_check CHECK (event_id IS NOT NULL OR year IS NOT NULL) NOT VALID;

ALTER TABLE public.vendor_quotes
  ADD COLUMN event_id uuid,
  ALTER COLUMN year DROP NOT NULL,
  ADD CONSTRAINT vendor_quotes_event_same_org_fkey
    FOREIGN KEY (org_id, event_id) REFERENCES public.events (org_id, id) NOT VALID,
  ADD CONSTRAINT vendor_quotes_event_or_legacy_year_check CHECK (event_id IS NOT NULL OR year IS NOT NULL) NOT VALID;
ALTER TABLE public.vendor_quotes ADD CONSTRAINT vendor_quotes_vendor_same_org_fkey
  FOREIGN KEY (org_id, vendor_id) REFERENCES public.vendors (org_id, id) NOT VALID;
ALTER TABLE public.vendor_quotes DROP CONSTRAINT vendor_quotes_vendor_id_year_key;
CREATE UNIQUE INDEX vendor_quotes_legacy_vendor_year_key
  ON public.vendor_quotes (org_id, vendor_id, year) WHERE event_id IS NULL;
CREATE UNIQUE INDEX vendor_quotes_event_vendor_key
  ON public.vendor_quotes (org_id, event_id, vendor_id) WHERE event_id IS NOT NULL;

ALTER TABLE public.vendor_payments
  ADD COLUMN event_id uuid,
  ADD CONSTRAINT vendor_payments_event_same_org_fkey
    FOREIGN KEY (org_id, event_id) REFERENCES public.events (org_id, id) NOT VALID,
  ADD CONSTRAINT vendor_payments_vendor_same_org_fkey
    FOREIGN KEY (org_id, vendor_id) REFERENCES public.vendors (org_id, id) NOT VALID;

ALTER TABLE public.givebutter_widgets
  ADD COLUMN event_id uuid,
  ALTER COLUMN year DROP NOT NULL,
  ALTER COLUMN year DROP DEFAULT,
  ADD CONSTRAINT givebutter_widgets_event_same_org_fkey
    FOREIGN KEY (org_id, event_id) REFERENCES public.events (org_id, id) NOT VALID,
  ADD CONSTRAINT givebutter_widgets_event_or_legacy_year_check CHECK (event_id IS NOT NULL OR year IS NOT NULL) NOT VALID;
ALTER TABLE public.givebutter_widgets DROP CONSTRAINT givebutter_widgets_org_category_tier_year_unique;
CREATE UNIQUE INDEX givebutter_widgets_legacy_category_tier_year_key
  ON public.givebutter_widgets (org_id, category, tier_key, year) WHERE event_id IS NULL;
CREATE UNIQUE INDEX givebutter_widgets_event_category_tier_key
  ON public.givebutter_widgets (org_id, event_id, category, tier_key) WHERE event_id IS NOT NULL;

CREATE INDEX discount_code_events_event_idx ON public.discount_code_events (org_id, event_id);
