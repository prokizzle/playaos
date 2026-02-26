-- RV Fee Trigger: Automatically assign RV fee tier when shelter is created/updated
-- Per NotebookLM MVP requirement: Creating shelter with 30A/50A automatically assigns correct fee tier

-- Function to assign RV fee tier based on shelter amperage
CREATE OR REPLACE FUNCTION assign_rv_fee_tier()
RETURNS TRIGGER AS $$
DECLARE
  tier_id UUID;
  tier_name TEXT;
  existing_tier_name TEXT;
BEGIN
  -- Only process RV shelters with amperage specified
  IF NEW.shelter_type != 'rv' OR NEW.rv_amperage IS NULL THEN
    RETURN NEW;
  END IF;

  -- Determine tier name based on amperage
  tier_name := CASE
    WHEN NEW.rv_amperage >= 50 THEN 'rv_50amp'
    ELSE 'rv_30amp'
  END;

  -- Get the fee tier ID for this year
  SELECT id INTO tier_id
  FROM fee_tiers
  WHERE name = tier_name
    AND year = NEW.year
    AND is_active = true;

  -- If no tier found, skip (don't error)
  IF tier_id IS NULL THEN
    RETURN NEW;
  END IF;

  -- Check if user already has a fee assignment for this year
  SELECT ft.name INTO existing_tier_name
  FROM fee_assignments fa
  JOIN fee_tiers ft ON fa.fee_tier_id = ft.id
  WHERE fa.user_id = NEW.owner_user_id
    AND fa.year = NEW.year;

  -- Only upgrade tiers, never downgrade (base < rv_30amp < rv_50amp)
  -- Skip if user already has the same or higher tier
  IF existing_tier_name IS NOT NULL THEN
    IF existing_tier_name = 'rv_50amp' THEN
      -- Already at highest tier
      RETURN NEW;
    ELSIF existing_tier_name = 'rv_30amp' AND tier_name != 'rv_50amp' THEN
      -- Already at 30amp, only upgrade to 50amp
      RETURN NEW;
    END IF;
  END IF;

  -- Upsert the fee assignment
  INSERT INTO fee_assignments (user_id, year, fee_tier_id, assigned_at, notes)
  VALUES (
    NEW.owner_user_id,
    NEW.year,
    tier_id,
    NOW(),
    'Auto-assigned by RV shelter creation/update'
  )
  ON CONFLICT (user_id, year)
  DO UPDATE SET
    fee_tier_id = tier_id,
    assigned_at = NOW(),
    notes = CASE
      WHEN fee_assignments.notes IS NULL THEN 'Auto-upgraded by RV shelter update'
      ELSE fee_assignments.notes || '; Auto-upgraded by RV shelter update'
    END;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- Create trigger on shelters table
DROP TRIGGER IF EXISTS shelter_rv_fee_trigger ON shelters;
CREATE TRIGGER shelter_rv_fee_trigger
  AFTER INSERT OR UPDATE OF shelter_type, rv_amperage, owner_user_id
  ON shelters
  FOR EACH ROW
  EXECUTE FUNCTION assign_rv_fee_tier();

COMMENT ON FUNCTION assign_rv_fee_tier() IS 'Automatically assigns RV fee tier when shelter with 30A/50A is created or updated';
