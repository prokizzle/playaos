-- Migration: Add Interview Round Robin Assignment
-- Phase 2: Advanced Interview Automation

-- View to track interviewer assignment counts for current year
-- Used for round-robin assignment to balance workload
CREATE OR REPLACE VIEW interviewer_workload AS
SELECT
  p.id as interviewer_id,
  p.name as interviewer_name,
  COUNT(a.id) FILTER (WHERE a.status IN ('invite_sent', 'interview_scheduled')) as pending_interviews,
  COUNT(a.id) FILTER (WHERE a.status = 'interviewed') as completed_interviews,
  COUNT(a.id) as total_assigned,
  MAX(a.reviewed_at) as last_assigned_at
FROM profiles p
LEFT JOIN applications a ON a.assigned_interviewer_id = p.id
  AND a.year = EXTRACT(YEAR FROM CURRENT_DATE)
WHERE p.role = 'admin'
GROUP BY p.id, p.name
ORDER BY pending_interviews ASC, last_assigned_at ASC NULLS FIRST;

-- Function to get the next interviewer using round-robin
-- Returns the admin with the fewest pending interviews
-- If tied, picks the one who was assigned longest ago (or never)
CREATE OR REPLACE FUNCTION get_next_interviewer()
RETURNS UUID AS $$
DECLARE
  next_interviewer_id UUID;
BEGIN
  SELECT interviewer_id INTO next_interviewer_id
  FROM interviewer_workload
  ORDER BY pending_interviews ASC, last_assigned_at ASC NULLS FIRST
  LIMIT 1;

  RETURN next_interviewer_id;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- Grant execute permission to authenticated users
GRANT EXECUTE ON FUNCTION get_next_interviewer() TO authenticated;

-- Comment for documentation
COMMENT ON VIEW interviewer_workload IS 'Tracks interview assignments per admin for round-robin distribution';
COMMENT ON FUNCTION get_next_interviewer() IS 'Returns UUID of admin with fewest pending interviews for round-robin assignment';
