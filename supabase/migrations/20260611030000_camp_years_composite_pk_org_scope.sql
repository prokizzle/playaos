-- camp_years.year was the sole primary key, making the table effectively
-- single-tenant: only one org could ever own a given calendar year (a second
-- org calling startCampYear/activate for the same year hit a duplicate-key
-- error). Restore multi-tenancy with a composite (year, org_id) primary key,
-- and rescope the self-referential rollover FK to match.
alter table public.camp_years drop constraint camp_years_rolled_from_year_fkey;
alter table public.camp_years drop constraint camp_years_pkey;
alter table public.camp_years add constraint camp_years_pkey primary key (year, org_id);
alter table public.camp_years
  add constraint camp_years_rolled_from_year_fkey
  foreign key (rolled_from_year, org_id)
  references public.camp_years (year, org_id);
