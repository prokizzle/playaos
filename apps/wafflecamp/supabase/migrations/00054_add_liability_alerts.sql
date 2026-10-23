-- Migration: Add Liability Alert Views and Functions
-- Phase 8: AI-Driven Operations - Liability Auditor

-- View for members arriving within 48 hours without signed waivers
CREATE OR REPLACE VIEW liability_alerts AS
SELECT
  p.id as user_id,
  p.name,
  p.email,
  p.phone,
  p.arrival_date,
  p.arrival_date - CURRENT_DATE as days_until_arrival,
  CASE
    WHEN p.arrival_date = CURRENT_DATE THEN 'arriving_today'
    WHEN p.arrival_date = CURRENT_DATE + 1 THEN 'arriving_tomorrow'
    ELSE 'arriving_soon'
  END as urgency,
  COALESCE(
    (
      SELECT ARRAY_AGG(d.name ORDER BY d.name)
      FROM documents d
      WHERE d.document_type = 'required'
        AND d.is_active = true
        AND d.year = EXTRACT(YEAR FROM CURRENT_DATE)
        AND NOT EXISTS (
          SELECT 1 FROM document_signatures ds
          WHERE ds.document_id = d.id
            AND ds.user_id = p.id
        )
    ),
    ARRAY[]::TEXT[]
  ) as unsigned_documents
FROM profiles p
WHERE
  p.role IN ('member', 'admin')
  AND p.is_attending_this_year = true
  AND p.arrival_date IS NOT NULL
  AND p.arrival_date <= CURRENT_DATE + INTERVAL '2 days'
  AND p.arrival_date >= CURRENT_DATE
  AND EXISTS (
    -- Has at least one unsigned required document
    SELECT 1 FROM documents d
    WHERE d.document_type = 'required'
      AND d.is_active = true
      AND d.year = EXTRACT(YEAR FROM CURRENT_DATE)
      AND NOT EXISTS (
        SELECT 1 FROM document_signatures ds
        WHERE ds.document_id = d.id
          AND ds.user_id = p.id
      )
  )
ORDER BY p.arrival_date, p.name;

-- Grant access
GRANT SELECT ON liability_alerts TO authenticated;

COMMENT ON VIEW liability_alerts IS 'Members arriving within 48 hours with unsigned required documents';

-- View for shift gap analysis - members with no shifts signed up
CREATE OR REPLACE VIEW shift_gap_members AS
SELECT
  p.id as user_id,
  p.name,
  p.email,
  p.phone,
  p.arrival_date,
  p.departure_date,
  p.departure_date - p.arrival_date as days_attending,
  (
    SELECT COUNT(*)
    FROM shift_signups ss
    WHERE ss.user_id = p.id
      AND ss.status != 'cancelled'
  ) as shift_count
FROM profiles p
WHERE
  p.role IN ('member', 'admin')
  AND p.is_attending_this_year = true
  AND p.status = 'active'
  AND p.arrival_date IS NOT NULL
  AND p.departure_date IS NOT NULL
  AND NOT EXISTS (
    -- No active shift signups
    SELECT 1 FROM shift_signups ss
    WHERE ss.user_id = p.id
      AND ss.status != 'cancelled'
  )
ORDER BY p.name;

GRANT SELECT ON shift_gap_members TO authenticated;

COMMENT ON VIEW shift_gap_members IS 'Active members with no shift signups for persuasion campaigns';
