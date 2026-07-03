-- PLA-869 (Slice B): platform_staff — PlayaOS internal staff who moderate the
-- cross-camp public marketplace. A row (keyed by the Supabase auth user id)
-- grants access to the moderation queue; membership is the platform-staff gate.
--
-- Seeded manually (insert the staff member's auth.users.id). Server-only: RLS is
-- enabled with NO policies, so no client role can read or write it — only the
-- privileged server client (which bypasses RLS) touches it.

set lock_timeout = '2s';
set statement_timeout = '30s';

create table public.platform_staff (
  supabase_user_id uuid primary key,
  note text,
  created_at timestamptz not null default now()
);

alter table public.platform_staff enable row level security;
