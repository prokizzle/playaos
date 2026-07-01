-- PLA-873 (M5): camp-scoped, members-only marketplace listings.
--
-- Adds `scope` (public|camp) + `org_id` to listings. Public listings stay
-- world-readable (the existing gift-layer marketplace); camp listings are
-- visible only to members of the owning org (RLS via the JWT `org_id` claim) —
-- the paid unlock, gated at the app layer by
-- checkPlanLimit(orgId, 'campScopedMarketplace').

set lock_timeout = '2s';
set statement_timeout = '30s';

alter table public.listings
  add column scope text not null default 'public',
  add column org_id uuid;

-- FK + checks added NOT VALID: the new columns are all-NULL / default 'public',
-- so every existing row already satisfies them — skip the blocking full-table scan.
alter table public.listings
  add constraint listings_org_id_fkey foreign key (org_id)
  references public.organizations (id) on delete cascade not valid;

alter table public.listings
  add constraint listings_scope_check check (scope in ('public', 'camp')) not valid;

-- A public listing has no org; a camp listing must name its org.
alter table public.listings
  add constraint listings_scope_org_check check (
    (scope = 'public' and org_id is null) or (scope = 'camp' and org_id is not null)
  ) not valid;

-- Public browse must NOT leak camp listings.
drop policy if exists listings_select_active on public.listings;
create policy listings_select_active on public.listings
  for select using (status = 'active' and scope = 'public');

-- Camp listings are visible to members of the owning org (active JWT org context).
-- status='active' mirrors the public policy so a removed camp listing isn't
-- readable by other members (the owner still sees it via listings_select_own).
create policy listings_select_camp_member on public.listings
  for select to authenticated
  using (scope = 'camp' and status = 'active' and org_id = public.current_org_id());

-- Tighten own-writes so a member can't post/edit a camp listing into a foreign org.
drop policy if exists listings_insert_own on public.listings;
create policy listings_insert_own on public.listings
  for insert to authenticated
  with check (
    user_id = public.current_supabase_user_id()
    and (
      (scope = 'public' and org_id is null)
      or (scope = 'camp' and org_id = public.current_org_id())
    )
  );

drop policy if exists listings_update_own on public.listings;
create policy listings_update_own on public.listings
  for update to authenticated
  using (user_id = public.current_supabase_user_id())
  with check (
    user_id = public.current_supabase_user_id()
    and (
      (scope = 'public' and org_id is null)
      or (scope = 'camp' and org_id = public.current_org_id())
    )
  );

-- Images follow their parent listing's visibility: public images for everyone,
-- camp images only for members of the owning org. Self-contained (doesn't rely
-- on listings-RLS inheritance into the subquery) so a future direct query path
-- can't expose camp images.
drop policy if exists listing_images_select on public.listing_images;
create policy listing_images_select on public.listing_images
  for select using (
    exists (
      select 1 from public.listings l
      where l.id = listing_id
        and l.status = 'active'
        and (l.scope = 'public' or l.org_id = public.current_org_id())
    )
  );
