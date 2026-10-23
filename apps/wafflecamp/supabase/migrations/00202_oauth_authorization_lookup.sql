-- Provides a secure way for the application to look up an OAuth authorization
-- record from the auth schema (which PostgREST doesn't expose).
-- Used by the consent page to recover redirect URLs for auto-approved
-- authorizations that the Supabase SDK can no longer process.
create or replace function public.lookup_oauth_authorization(
  p_authorization_id text,
  p_user_id uuid
)
returns table (
  authorization_code text,
  redirect_uri text,
  state text,
  status text,
  expires_at timestamptz
)
language sql
security definer
set search_path = ''
as $$
  select
    a.authorization_code,
    a.redirect_uri,
    a.state,
    a.status,
    a.expires_at
  from auth.oauth_authorizations a
  where a.authorization_id = p_authorization_id
    and a.user_id = p_user_id
  limit 1;
$$;

-- Only the service role should call this function
revoke execute on function public.lookup_oauth_authorization(text, uuid) from public;
revoke execute on function public.lookup_oauth_authorization(text, uuid) from anon;
revoke execute on function public.lookup_oauth_authorization(text, uuid) from authenticated;
grant execute on function public.lookup_oauth_authorization(text, uuid) to service_role;
