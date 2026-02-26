-- Profile edit audit log for admin edits
create table if not exists profile_edit_logs (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null references profiles(id) on delete cascade,
  editor_user_id uuid not null references auth.users(id) on delete set null,
  changes jsonb not null default '{}',
  created_at timestamptz not null default now()
);

-- Indexes for common queries
create index idx_profile_edit_logs_profile on profile_edit_logs(profile_id, created_at desc);
create index idx_profile_edit_logs_editor on profile_edit_logs(editor_user_id);

-- RLS: only service role can insert; admins can read logs for any profile
alter table profile_edit_logs enable row level security;

create policy "Service role can manage edit logs"
  on profile_edit_logs
  for all
  using (auth.role() = 'service_role')
  with check (auth.role() = 'service_role');

create policy "Admins can view edit logs"
  on profile_edit_logs
  for select
  using (
    exists (
      select 1 from profiles
      where profiles.id = auth.uid()
      and profiles.role in ('admin', 'super_admin')
    )
  );
