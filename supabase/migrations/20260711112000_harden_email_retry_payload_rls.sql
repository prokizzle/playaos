-- PLA-801 follow-up: email_retries now stores rendered email bodies for retry
-- re-sends. Those payloads can contain member PII and one-time links, so browser
-- reads must be admin-gated rather than org-member-wide.
set lock_timeout = '2s';
set statement_timeout = '30s';

drop policy if exists email_retries_read_org on public.email_retries;

create policy "email_retries_read_admin" on public.email_retries
  for select to authenticated
  using (
    org_id = public.current_org_id()
    and exists (
      select 1 from public.profiles p
      where p.supabase_user_id = public.current_supabase_user_id()
        and p.org_id = email_retries.org_id
        and p.role in ('admin', 'super_admin')
    )
  );
