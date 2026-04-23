-- Restore org_id on daily_headcount for tenant-scoped admin exports.

create or replace view public.daily_headcount as
select
  p.org_id,
  d.date_value,
  count(distinct p.id) as total_present,
  count(distinct case when 'vegan'::text = any (p.dietary_restrictions) then p.id else null::uuid end) as vegans,
  count(distinct case when 'vegetarian'::text = any (p.dietary_restrictions) then p.id else null::uuid end) as vegetarians,
  count(distinct case when 'gluten-free'::text = any (p.dietary_restrictions) then p.id else null::uuid end) as gluten_free,
  count(distinct case when 'dairy-free'::text = any (p.dietary_restrictions) then p.id else null::uuid end) as dairy_free,
  count(distinct case when 'nut-allergy'::text = any (p.dietary_restrictions) then p.id else null::uuid end) as nut_allergies
from (
  select generate_series(
    make_date(extract(year from current_date)::int, 8, 20)::timestamp with time zone,
    make_date(extract(year from current_date)::int, 9, 8)::timestamp with time zone,
    '1 day'::interval
  )::date as date_value
) d
cross join public.profiles p
join public.member_camp_years cy
  on cy.user_id = p.id
  and cy.org_id = p.org_id
  and cy.year::numeric = extract(year from current_date)
where p.role = any (array['member'::text, 'admin'::text])
  and (cy.arrival_date is null or cy.arrival_date <= d.date_value)
  and (cy.departure_date is null or cy.departure_date >= d.date_value)
group by p.org_id, d.date_value
order by p.org_id, d.date_value;

revoke all on table public.daily_headcount from anon, authenticated, service_role;
grant select on table public.daily_headcount to authenticated;
grant select on table public.daily_headcount to service_role;

create or replace view public.kitchen_allergy_alerts as
select
  p.org_id,
  cy.arrival_date as date,
  extract(year from cy.arrival_date) as year,
  array_agg(distinct restriction.restriction) filter (where restriction.restriction is not null) as dietary_restrictions,
  count(distinct p.id) filter (where p.has_epipen = true) as epipen_count,
  count(distinct p.id) as total_with_restrictions
from public.profiles p
join public.member_camp_years cy
  on cy.user_id = p.id
  and cy.org_id = p.org_id
  and cy.year::numeric = extract(year from current_date)
cross join lateral unnest(p.dietary_restrictions) restriction(restriction)
where cy.arrival_date is not null
  and p.dietary_restrictions is not null
  and array_length(p.dietary_restrictions, 1) > 0
group by p.org_id, cy.arrival_date, extract(year from cy.arrival_date);

revoke all on table public.kitchen_allergy_alerts from anon, authenticated, service_role;
grant select on table public.kitchen_allergy_alerts to authenticated;
grant select on table public.kitchen_allergy_alerts to service_role;
