-- PLA-969: Camp member groups + group leaders — foundation.
-- A member_group is a durable set of members (household / RV / crew) with a
-- designated leader who can manage their members and act on their behalf. It is
-- ORTHOGONAL to shelters (physical lodging) — a crew may span shelters and the
-- leader need not be the shelter owner. Leadership is RELATIONAL, not a CASL
-- role: every on-behalf write is gated in @playa-os/portal-data by
-- assertLeadsGroupContaining(). These tables are org-scoped like every tenant
-- table; writes go through the privileged RLS-bypassing client (ADR-013).

-- Guard the FK locks (Squawk require-timeout-settings).
set lock_timeout = '2s';
set statement_timeout = '20s';

CREATE TABLE public.member_groups (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id            uuid NOT NULL REFERENCES public.organizations (id) ON DELETE CASCADE,
  name              text,
  leader_profile_id uuid REFERENCES public.profiles (id) ON DELETE SET NULL,
  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_member_groups_org ON public.member_groups (org_id);
CREATE INDEX idx_member_groups_leader ON public.member_groups (leader_profile_id);

ALTER TABLE public.member_groups ENABLE ROW LEVEL SECURITY;

-- SELECT-only RLS: members of the org can read groups. Writes (create group,
-- add/invite members) go through the privileged client + domain guards.
CREATE POLICY member_groups_select_org ON public.member_groups
  FOR SELECT
  TO authenticated
  USING (org_id = current_org_id());

DROP TRIGGER IF EXISTS handle_updated_at ON public.member_groups;
CREATE TRIGGER handle_updated_at
  BEFORE UPDATE ON public.member_groups
  FOR EACH ROW EXECUTE FUNCTION moddatetime(updated_at);


CREATE TABLE public.member_group_members (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id      uuid NOT NULL REFERENCES public.organizations (id) ON DELETE CASCADE,
  group_id    uuid NOT NULL REFERENCES public.member_groups (id) ON DELETE CASCADE,
  profile_id  uuid NOT NULL REFERENCES public.profiles (id) ON DELETE CASCADE,
  role        text NOT NULL DEFAULT 'member'
                CHECK (role = ANY (ARRAY['leader'::text, 'member'::text])),
  invited_by  uuid REFERENCES public.profiles (id) ON DELETE SET NULL,
  status      text NOT NULL DEFAULT 'pending'
                CHECK (status = ANY (ARRAY['pending'::text, 'active'::text, 'declined'::text])),
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT member_group_members_group_id_profile_id_key UNIQUE (group_id, profile_id)
);

CREATE INDEX idx_member_group_members_org ON public.member_group_members (org_id);
CREATE INDEX idx_member_group_members_group ON public.member_group_members (group_id);
CREATE INDEX idx_member_group_members_profile ON public.member_group_members (profile_id);

-- A profile can be an ACTIVE member of at most one group per org, so the
-- leader-of-a-given-member resolution is unambiguous. Pending/declined rows do
-- not occupy the slot, so a pending invite to a second group is allowed until
-- accepted (at which point the app must resolve the conflict).
CREATE UNIQUE INDEX member_group_members_one_active_per_member
  ON public.member_group_members (org_id, profile_id)
  WHERE status = 'active';

ALTER TABLE public.member_group_members ENABLE ROW LEVEL SECURITY;

CREATE POLICY member_group_members_select_org ON public.member_group_members
  FOR SELECT
  TO authenticated
  USING (org_id = current_org_id());

DROP TRIGGER IF EXISTS handle_updated_at ON public.member_group_members;
CREATE TRIGGER handle_updated_at
  BEFORE UPDATE ON public.member_group_members
  FOR EACH ROW EXECUTE FUNCTION moddatetime(updated_at);
