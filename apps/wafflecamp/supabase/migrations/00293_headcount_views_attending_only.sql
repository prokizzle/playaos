-- Finish what 00291 started: apply the attending filter to the remaining headcount views.
--
-- 00291 made daily_headcount count confirmed attendees only, and 00292 published the
-- date-less gap alongside it. But build_week_headcount, strike_crew_headcount and
-- tshirt_size_totals were last defined in 00189 and still count every member with a
-- camp-year row for the year, whatever they answered:
--
--   FROM profiles p
--   JOIN member_camp_years cy ON cy.user_id = p.id AND cy.year = EXTRACT(YEAR FROM CURRENT_DATE)
--   WHERE p.role IN ('member', 'admin')
--
-- That population includes not_attending, undecided, and never-answered. It matters
-- most here because is_build_week and is_strike are copied from application
-- .build_available / .strike_available at approval time and never revisited — a member
-- who signed up eight months ago and has since dropped keeps both flags forever, so
-- these counts drift further from the truth the longer the season runs.
--
-- The admin rosters that drill into these tiles now filter on attendance_response, so
-- without this the tile and the page it links to state different numbers for the same
-- question. Crews get sized off the tile.

-- build_week_headcount: arrival before burn_week.date means early arrival
DROP VIEW IF EXISTS public.build_week_headcount;

CREATE VIEW public.build_week_headcount AS
SELECT
  count(DISTINCT p.id) AS sap_count,
  count(DISTINCT CASE WHEN cy.is_build_week = true THEN p.id END) AS confirmed_build_week,
  count(DISTINCT CASE WHEN cy.build_arrival_date IS NOT NULL THEN p.id END) AS has_build_arrival
FROM profiles p
JOIN member_camp_years cy ON cy.user_id = p.id AND cy.year = EXTRACT(YEAR FROM CURRENT_DATE)
WHERE p.role IN ('member', 'admin')
  AND cy.attendance_response = 'attending'
  AND (
    cy.is_build_week = true
    OR cy.arrival_date < (SELECT date FROM important_dates WHERE slug = 'burn_week' AND year = EXTRACT(YEAR FROM CURRENT_DATE))
  );

COMMENT ON VIEW public.build_week_headcount IS
  'Build week population: members/admins attending this year who are flagged is_build_week or arrive before burn week. Matches /admin/headcounts/build-week.';

-- strike_crew_headcount: departure after burn_week.end_date means staying for strike
DROP VIEW IF EXISTS public.strike_crew_headcount;

CREATE VIEW public.strike_crew_headcount AS
SELECT count(DISTINCT p.id) AS strike_crew_count
FROM profiles p
JOIN member_camp_years cy ON cy.user_id = p.id AND cy.year = EXTRACT(YEAR FROM CURRENT_DATE)
WHERE p.role IN ('member', 'admin')
  AND cy.attendance_response = 'attending'
  AND (
    cy.is_strike = true
    OR cy.departure_date > (SELECT end_date FROM important_dates WHERE slug = 'burn_week' AND year = EXTRACT(YEAR FROM CURRENT_DATE))
  );

COMMENT ON VIEW public.strike_crew_headcount IS
  'Strike crew population: members/admins attending this year who are flagged is_strike or depart after burn week. Matches /admin/headcounts/strike.';

-- tshirt_size_totals: shirts are ordered for people who are coming.
--
-- Unlike food, an over-order here is recoverable — the shirts keep. It is filtered
-- anyway because the number sits on the same page as the corrected headcounts, and one
-- unfiltered figure beside them re-creates exactly the confusion this set of migrations
-- exists to remove.
DROP VIEW IF EXISTS public.tshirt_size_totals;

CREATE VIEW public.tshirt_size_totals AS
SELECT
  COALESCE(p.tshirt_size, 'Not specified') AS size,
  count(*) AS count
FROM profiles p
JOIN member_camp_years cy ON cy.user_id = p.id AND cy.year = EXTRACT(YEAR FROM CURRENT_DATE)
WHERE p.role IN ('member', 'admin')
  AND cy.attendance_response = 'attending'
GROUP BY p.tshirt_size
ORDER BY
  CASE p.tshirt_size
    WHEN 'XS' THEN 1
    WHEN 'S' THEN 2
    WHEN 'M' THEN 3
    WHEN 'L' THEN 4
    WHEN 'XL' THEN 5
    WHEN '2XL' THEN 6
    WHEN '3XL' THEN 7
    ELSE 8
  END;

COMMENT ON VIEW public.tshirt_size_totals IS
  'Shirt size breakdown for members/admins attending this year.';

-- Restore the grants lost with the DROP, matching 00292: signed-in roles only.
--
-- The revokes are not redundant. Supabase grants anon full rights on anything newly
-- created in public by default, and these views carry no security_invoker, so they read
-- profiles as the owner and RLS never runs. Without this, camp population is readable
-- with the publishable anon key by anyone who knows the project URL.
REVOKE ALL ON public.build_week_headcount FROM anon;
REVOKE ALL ON public.strike_crew_headcount FROM anon;
REVOKE ALL ON public.tshirt_size_totals FROM anon;
GRANT SELECT ON public.build_week_headcount TO authenticated, service_role;
GRANT SELECT ON public.strike_crew_headcount TO authenticated, service_role;
GRANT SELECT ON public.tshirt_size_totals TO authenticated, service_role;
