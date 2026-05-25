-- Change profiles unique index from clerk_user_id alone to (clerk_user_id, org_id)
-- to support multi-tenant: one legacy auth user can have profiles in multiple orgs.
DROP INDEX IF EXISTS profiles_clerk_user_id_key;
CREATE UNIQUE INDEX profiles_clerk_user_id_org_id_key ON public.profiles USING btree (clerk_user_id, org_id);
