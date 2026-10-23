-- Publish the attendance gap instead of burying it, and give food planning its own number.
--
-- Migration 00291 made total_present honest (attending + known dates), but that left
-- 34 members who said they are attending and simply never supplied travel dates
-- invisible — 21 of them have already paid base dues. Catering strictly to
-- total_present would knowingly under-feed them, and at BRC there is no resupply.
--
-- Assuming those 34 are present every day is worse in the other direction: on the
-- first build-week day it books 36 people when 2 are confirmed, ordering perishables
-- into scarce cooler space. Instead, distribute the unknowns along the arrival and
-- departure curve the known attendees actually describe:
--
--   share             = total_present / known_total
--   projected_present = total_present + round(unknown_total * share)
--
-- At peak that lands within 1 of the naive upper bound (74 vs 75), where under-buying
-- is the fatal error. At the shoulders it collapses to 4 instead of 36, where
-- over-buying is pure waste. No buffer percentage to tune.
--
-- The same share scales each dietary bucket, using the date-less members' actual
-- restrictions rather than a blanket ratio. Bulk quantities and special-diet plating
-- must move together: scaling the food but not the vegan count just relocates the
-- shortfall onto the vegans.
--
-- Three population columns, three meanings:
--   total_present     — confirmed. Drives logistics, rosters, ops.
--   unknown_dates     — the size of the gap. Drives chasing people for dates.
--   projected_present — planning estimate. Drives food.
-- Dietary columns follow projected_present, not total_present.

-- New columns land mid-list, which CREATE OR REPLACE VIEW cannot do, so both views are
-- dropped and rebuilt. kitchen_ingredient_needs depends on daily_headcount and must go first.
drop view if exists public.kitchen_ingredient_needs;
drop view if exists public.daily_headcount;

create view public.daily_headcount as
with normalized as (
  select
    p.id,
    public.normalize_dietary_restrictions(p.dietary_restrictions) as restrictions,
    -- Free-text allergies live in their own column; blank strings are not a restriction.
    nullif(btrim(coalesce(p.other_allergies, '')), '') as other_allergies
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
),
attendees as (
  select
    cy.user_id,
    cy.arrival_date,
    cy.departure_date,
    (cy.arrival_date is null or cy.departure_date is null) as dates_unknown
  from member_camp_years cy
  join profiles p on p.id = cy.user_id
  where cy.year::numeric = extract(year from current_date)
    and p.role = any (array['member', 'admin'])
    and cy.attendance_response = 'attending'
),
-- Camp-wide totals for the date-less population: headcount plus their dietary needs.
-- These are constants across the series; only the per-day share varies.
unknown_totals as (
  select
    count(*) as headcount,
    count(*) filter (where 'vegan' = any (n.restrictions)) as vegans,
    count(*) filter (where 'vegetarian' = any (n.restrictions)) as vegetarians,
    count(*) filter (where 'gluten_free' = any (n.restrictions)) as gluten_free,
    count(*) filter (where 'dairy_free' = any (n.restrictions)) as dairy_free,
    count(*) filter (where 'nut_allergy' = any (n.restrictions)) as nut_allergies,
    count(*) filter (where 'shellfish' = any (n.restrictions)) as shellfish_allergies,
    count(*) filter (where 'egg_allergy' = any (n.restrictions)) as egg_allergies,
    count(*) filter (where 'wheat_allergy' = any (n.restrictions)) as wheat_allergies,
    count(*) filter (
      where n.other_allergies is not null
         or exists (select 1 from unnest(n.restrictions) as r where r like 'other:%')
    ) as other_restrictions,
    (select count(*) from attendees where not dates_unknown) as known_total
  from attendees a
  join normalized n on n.id = a.user_id
  where a.dates_unknown
),
-- Confirmed population per day: attending, dates known, day inside the range.
confirmed as (
  select
    d.date_value,
    -- count(a.user_id), not count(*): the left join yields one all-NULL row on
    -- days nobody is present, and count(*) would score that as 1.
    count(a.user_id) as total_present,
    count(*) filter (where 'vegan' = any (n.restrictions)) as vegans,
    count(*) filter (where 'vegetarian' = any (n.restrictions)) as vegetarians,
    count(*) filter (where 'gluten_free' = any (n.restrictions)) as gluten_free,
    count(*) filter (where 'dairy_free' = any (n.restrictions)) as dairy_free,
    count(*) filter (where 'nut_allergy' = any (n.restrictions)) as nut_allergies,
    count(*) filter (where 'shellfish' = any (n.restrictions)) as shellfish_allergies,
    count(*) filter (where 'egg_allergy' = any (n.restrictions)) as egg_allergies,
    count(*) filter (where 'wheat_allergy' = any (n.restrictions)) as wheat_allergies,
    count(*) filter (
      where n.other_allergies is not null
         or exists (select 1 from unnest(n.restrictions) as r where r like 'other:%')
    ) as other_restrictions
  from camp_dates d
  left join attendees a
    on not a.dates_unknown
   and a.arrival_date <= d.date_value
   and a.departure_date >= d.date_value
  left join normalized n on n.id = a.user_id
  group by d.date_value
)
select
  c.date_value,
  c.total_present,
  u.headcount as unknown_dates,
  -- share is 0 when nobody has dates yet (season start), so every projection
  -- degrades to the confirmed count rather than to NULL.
  c.total_present + round(u.headcount * share.value)::bigint as projected_present,
  c.vegans + round(u.vegans * share.value)::bigint as vegans,
  c.vegetarians + round(u.vegetarians * share.value)::bigint as vegetarians,
  c.gluten_free + round(u.gluten_free * share.value)::bigint as gluten_free,
  c.dairy_free + round(u.dairy_free * share.value)::bigint as dairy_free,
  c.nut_allergies + round(u.nut_allergies * share.value)::bigint as nut_allergies,
  c.shellfish_allergies + round(u.shellfish_allergies * share.value)::bigint as shellfish_allergies,
  c.egg_allergies + round(u.egg_allergies * share.value)::bigint as egg_allergies,
  c.wheat_allergies + round(u.wheat_allergies * share.value)::bigint as wheat_allergies,
  c.other_restrictions + round(u.other_restrictions * share.value)::bigint as other_restrictions
from confirmed c
cross join unknown_totals u
cross join lateral (
  select coalesce(c.total_present::numeric / nullif(u.known_total, 0), 0) as value
) share
order by c.date_value;

comment on view public.daily_headcount is
  'Per-day camp population. total_present = attending with known dates covering the day (ops truth). unknown_dates = attending members missing travel dates. projected_present and every dietary column = confirmed plus date-less attendees distributed along the known arrival/departure curve (food planning).';

-- Food quantities follow the projection, not the confirmed count: under-ordering at
-- BRC cannot be fixed mid-event, and 21 of the date-less attendees have paid dues.
create view public.kitchen_ingredient_needs as
select
  -- Stays 'menu_item', the name this column has carried since 00189. The rebuild is here
  -- to change which headcount drives quantity_needed, not to rename the contract out
  -- from under anything querying the view over PostgREST.
  m.name as menu_item,
  m.meal_type,
  m.date,
  h.projected_present as headcount,
  m.per_capita_quantity,
  ceiling(h.projected_present::numeric * coalesce(m.per_capita_quantity, 1::numeric)) as quantity_needed,
  m.description
from menu_items m
left join daily_headcount h on h.date_value = m.date
where m.year::numeric = extract(year from current_date)
order by m.date, m.meal_type;

comment on view public.kitchen_ingredient_needs is
  'Shopping quantities per menu item, scaled by projected_present (confirmed attendees plus date-less attendees distributed on the known arrival/departure curve).';

-- Restore read access lost with the DROP. Matches 00039's original grant: signed-in
-- roles only.
--
-- The revoke is not redundant. Supabase's default privileges hand anon full rights on
-- anything newly created in public, and these views have no security_invoker, so they
-- read profiles as the owner and RLS never runs. Without this, camp population and
-- per-day dietary counts are readable with the publishable anon key by anyone who
-- knows the project URL. Every consumer (admin pages, exports, kitchen briefing) is
-- authenticated or service-role, so anon loses nothing.
revoke all on public.daily_headcount from anon;
revoke all on public.kitchen_ingredient_needs from anon;
grant select on public.daily_headcount to authenticated, service_role;
grant select on public.kitchen_ingredient_needs to authenticated, service_role;
