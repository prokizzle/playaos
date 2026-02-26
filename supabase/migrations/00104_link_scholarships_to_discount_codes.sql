-- Migration: Link Scholarships to Discount Codes
-- Adds discount_code_id FK to scholarships so each scholarship promo code
-- is backed by a validated discount_codes entry (uniqueness, usage tracking, lifecycle).

-- ============================================
-- 1. ADD FK COLUMN
-- ============================================
ALTER TABLE scholarships
ADD COLUMN IF NOT EXISTS discount_code_id UUID REFERENCES discount_codes(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_scholarships_discount_code ON scholarships(discount_code_id);

-- ============================================
-- 2. BACKFILL: Create discount_codes for existing scholarships
-- ============================================
-- For each scholarship that doesn't yet have a linked discount_code,
-- insert a corresponding discount_codes row and link it.

DO $$
DECLARE
  rec RECORD;
  new_code_id UUID;
BEGIN
  FOR rec IN
    SELECT id, promo_code, discount_amount, year, status
    FROM scholarships
    WHERE discount_code_id IS NULL
  LOOP
    -- Check if a discount_code with this code already exists
    SELECT dc.id INTO new_code_id
    FROM discount_codes dc
    WHERE dc.code = rec.promo_code;

    IF new_code_id IS NULL THEN
      INSERT INTO discount_codes (
        code, description, discount_type, discount_value,
        applies_to, max_uses, current_uses, year, is_active
      ) VALUES (
        rec.promo_code,
        'Scholarship discount',
        'fixed',
        rec.discount_amount,
        ARRAY['base_dues'],
        1,
        CASE WHEN rec.status = 'used' THEN 1 ELSE 0 END,
        rec.year,
        rec.status = 'assigned'
      )
      RETURNING id INTO new_code_id;
    END IF;

    UPDATE scholarships SET discount_code_id = new_code_id WHERE id = rec.id;
  END LOOP;
END $$;

-- ============================================
-- 3. SERVICE_ROLE RLS POLICIES
-- ============================================
-- The GiveButter webhook runs with the service_role key and needs to
-- insert/update discount_codes and discounts_applied.

-- discount_codes: allow service_role full access
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE tablename = 'discount_codes' AND policyname = 'Service role full access on discount_codes'
  ) THEN
    CREATE POLICY "Service role full access on discount_codes"
      ON discount_codes FOR ALL TO service_role
      USING (true) WITH CHECK (true);
  END IF;
END $$;

-- discounts_applied: allow service_role full access
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE tablename = 'discounts_applied' AND policyname = 'Service role full access on discounts_applied'
  ) THEN
    CREATE POLICY "Service role full access on discounts_applied"
      ON discounts_applied FOR ALL TO service_role
      USING (true) WITH CHECK (true);
  END IF;
END $$;
