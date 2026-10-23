-- One-shot backfill: copy application answers into member_camp_years for
-- converted members where the field is currently NULL on mcy but set on the
-- application.
--
-- Bug: approveApplication() only upserts (user_id, year) into member_camp_years
-- and drops every other answer the applicant gave. 31 members lost their
-- ticket_status, 17 lost their build-week interest, 17 lost their strike
-- interest. The code fix lives in src/app/(portal)/admin/applications/actions.ts;
-- this migration repairs the existing data.
--
-- Conservative writes — only UPDATE columns where mcy currently has NULL so
-- explicit member self-service edits since approval are preserved.
--
-- Enum mapping for ticket_status:
--   applications.ticket_status TEXT  →  member_camp_years.ticket_status enum
--     'have_ticket'  →  'have_ticket'
--     'looking'      →  'need_ticket'

UPDATE member_camp_years cy
SET
  ticket_status = COALESCE(
    cy.ticket_status,
    CASE a.ticket_status
      WHEN 'have_ticket' THEN 'have_ticket'::ticket_status
      WHEN 'looking'     THEN 'need_ticket'::ticket_status
      ELSE NULL
    END
  ),
  is_build_week = COALESCE(cy.is_build_week, a.build_available),
  is_strike     = COALESCE(cy.is_strike, a.strike_available),
  updated_at = NOW()
FROM applications a
JOIN profiles p ON p.id = a.user_id
WHERE p.role = 'member'
  AND a.user_id = cy.user_id
  AND a.year = cy.year                -- match by camp year (apps has UNIQUE (user_id, year))
  AND a.status = 'approved'           -- only the approved application is the source of truth
  AND cy.year = EXTRACT(year FROM now())::integer
  AND (
    (cy.ticket_status IS NULL AND a.ticket_status IN ('have_ticket', 'looking'))
    OR (cy.is_build_week IS NULL AND a.build_available IS NOT NULL)
    OR (cy.is_strike     IS NULL AND a.strike_available IS NOT NULL)
  );
