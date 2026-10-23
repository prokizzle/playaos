-- Fix daily_headcount dietary columns returning zeros.
--
-- The view matched hyphenated keys ('gluten-free', 'dairy-free', 'nut-allergy')
-- while the profile form writes underscored keys (gluten_free, dairy_free,
-- nut_allergy), so those three columns were always 0. Legacy/imported rows also
-- carry title-cased and space-separated variants ('Vegetarian', 'Dairy-free',
-- 'Nut allergy'), which no exact match caught.
--
-- Normalize on read: lowercase, and collapse '-' and ' ' to '_'.

create or replace function public.normalize_dietary_restrictions(restrictions text[])
returns text[]
language sql
immutable
parallel safe
as $$
  select coalesce(
    array(
      -- Collapse runs of hyphens/whitespace to a single '_' so "Dairy - free" and
      -- "Dairy-free" both land on dairy_free.
      select regexp_replace(lower(trim(r)), '[-[:space:]]+', '_', 'g')
      from unnest(coalesce(restrictions, '{}'::text[])) as r
    ),
    '{}'::text[]
  );
$$;

comment on function public.normalize_dietary_restrictions(text[]) is
  'Canonicalizes profiles.dietary_restrictions values (lowercase, "-"/" " -> "_") so counts survive legacy label variants.';

create or replace view public.daily_headcount as
with normalized as (
  select
    p.id,
    p.role,
    public.normalize_dietary_restrictions(p.dietary_restrictions) as restrictions,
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
  -- Free-text entries the fixed buckets cannot represent. The profile form writes these
  -- to profiles.other_allergies; the 'other:<text>' array form only ever came from
  -- imported rows, so both are counted and a member carrying both is counted once.
  count(distinct case
    when p.other_allergies is not null
      or exists (
        select 1 from unnest(p.restrictions) as r where r like 'other:%'
      ) then p.id
  end) as other_restrictions
from camp_dates d
cross join normalized p
join member_camp_years cy
  on cy.user_id = p.id
 and cy.year::numeric = extract(year from current_date)
where p.role = any (array['member', 'admin'])
  and (cy.arrival_date is null or cy.arrival_date <= d.date_value)
  and (cy.departure_date is null or cy.departure_date >= d.date_value)
group by d.date_value
order by d.date_value;
