-- Restrict daily_headcount to confirmed attendees with known travel dates.
--
-- The view previously treated a NULL arrival_date or departure_date as "present",
-- and applied no attendance_response filter. With 49 of 94 camp-year rows carrying
-- no dates at all, those rows were counted on every day of the series, and
-- not_attending / undecided / no-response members were counted too. Peak day read
-- 93 when only 41 people had confirmed dates covering it.
--
-- Total Present now means: attendance_response = 'attending' AND the day falls
-- within a known arrival_date..departure_date range. Members who say they are
-- attending but have not supplied dates are excluded rather than assumed present
-- for the whole camp.

create or replace view public.daily_headcount as
with normalized as (
  select
    p.id,
    p.role,
    public.normalize_dietary_restrictions(p.dietary_restrictions) as restrictions
  from profiles p
),
camp_dates as (
  select generate_series(
    ((select important_dates.date - interval '7 days'
        from important_dates
       where important_dates.slug = 'burn_week'
         and important_dates.year::numeric = extract(year from current_date)))::date::timestamptz,
    ((select important_dates.end_date + interval '3 days'
        from important_dates
       where important_dates.slug = 'burn_week'
         and important_dates.year::numeric = extract(year from current_date)))::date::timestamptz,
    interval '1 day'
  )::date as date_value
)
select
  d.date_value,
  count(distinct p.id) as total_present,
  count(distinct case when 'vegan' = any (p.restrictions) then p.id end) as vegans,
  count(distinct case when 'vegetarian' = any (p.restrictions) then p.id end) as vegetarians,
  count(distinct case when 'gluten_free' = any (p.restrictions) then p.id end) as gluten_free,
  count(distinct case when 'dairy_free' = any (p.restrictions) then p.id end) as dairy_free,
  count(distinct case when 'nut_allergy' = any (p.restrictions) then p.id end) as nut_allergies,
  count(distinct case when 'shellfish' = any (p.restrictions) then p.id end) as shellfish_allergies,
  count(distinct case when 'egg_allergy' = any (p.restrictions) then p.id end) as egg_allergies,
  count(distinct case when 'wheat_allergy' = any (p.restrictions) then p.id end) as wheat_allergies,
  -- Free-text entries the fixed buckets cannot represent (stored as 'other:<text>').
  count(distinct case
    when exists (
      select 1 from unnest(p.restrictions) as r where r like 'other:%'
    ) then p.id
  end) as other_restrictions
from camp_dates d
cross join normalized p
join member_camp_years cy
  on cy.user_id = p.id
 and cy.year::numeric = extract(year from current_date)
where p.role = any (array['member', 'admin'])
  and cy.attendance_response = 'attending'
  and cy.arrival_date <= d.date_value
  and cy.departure_date >= d.date_value
group by d.date_value
order by d.date_value;

comment on view public.daily_headcount is
  'Per-day camp population: members/admins who responded "attending" AND whose known arrival..departure range covers the day. Attendees without travel dates are excluded, not assumed present.';
