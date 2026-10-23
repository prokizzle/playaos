-- Optional per–shelter-type slot counts for logistics planning (shelter_count vs configured max).
INSERT INTO camp_settings (key, value, description) VALUES
  (
    'shelter_slot_limits_by_type',
    '{}',
    'JSON map of shelter_type -> max slot count for current-year shelters. Empty object means no limits. Edited from Admin → Logistics.'
  )
ON CONFLICT (key) DO NOTHING;
