-- ADR-128 / playa-0i3qp.12.1: snapshot preparation requirements per event.
-- Existing checklist items remain reusable organization templates; completion records belong to
-- one event participation and retain the requirement version the participant acknowledged.
SET lock_timeout = '2s';
SET statement_timeout = '10min';

CREATE TABLE public.event_requirements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL,
  event_id uuid NOT NULL,
  template_item_id uuid,
  title text NOT NULL,
  description text,
  required boolean NOT NULL DEFAULT true,
  completion_mode text NOT NULL DEFAULT 'self_attest',
  template_version integer NOT NULL DEFAULT 1,
  sort_order integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT event_requirements_org_event_id_key UNIQUE (org_id, event_id, id),
  CONSTRAINT event_requirements_event_same_org_fkey
    FOREIGN KEY (org_id, event_id) REFERENCES public.events(org_id, id) ON DELETE CASCADE,
  CONSTRAINT event_requirements_template_same_org_fkey
    FOREIGN KEY (org_id, template_item_id) REFERENCES public.checklist_items(org_id, id),
  CONSTRAINT event_requirements_title_check CHECK (length(btrim(title)) BETWEEN 1 AND 200),
  CONSTRAINT event_requirements_completion_mode_check CHECK (completion_mode IN ('self_attest', 'admin_confirm')),
  CONSTRAINT event_requirements_template_version_check CHECK (template_version > 0)
);

CREATE INDEX event_requirements_org_event_sort_idx
  ON public.event_requirements (org_id, event_id, sort_order);

CREATE TABLE public.event_requirement_completions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL,
  event_id uuid NOT NULL,
  requirement_id uuid NOT NULL,
  profile_id uuid NOT NULL,
  completed_by_profile_id uuid,
  requirement_version integer NOT NULL,
  completed_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT event_requirement_completions_org_event_requirement_profile_key
    UNIQUE (org_id, event_id, requirement_id, profile_id),
  CONSTRAINT event_requirement_completions_requirement_same_event_fkey
    FOREIGN KEY (org_id, event_id, requirement_id)
    REFERENCES public.event_requirements(org_id, event_id, id) ON DELETE CASCADE,
  CONSTRAINT event_requirement_completions_participant_same_event_fkey
    FOREIGN KEY (org_id, event_id, profile_id)
    REFERENCES public.event_participations(org_id, event_id, profile_id) ON DELETE CASCADE,
  CONSTRAINT event_requirement_completions_actor_same_org_fkey
    FOREIGN KEY (org_id, completed_by_profile_id) REFERENCES public.profiles(org_id, id)
    ON DELETE SET NULL (completed_by_profile_id),
  CONSTRAINT event_requirement_completions_version_check CHECK (requirement_version > 0)
);

CREATE INDEX event_requirement_completions_org_event_profile_idx
  ON public.event_requirement_completions (org_id, event_id, profile_id);

ALTER TABLE public.event_requirements ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.event_requirement_completions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.event_requirements, public.event_requirement_completions FROM anon, authenticated;
GRANT SELECT ON public.event_requirements, public.event_requirement_completions TO authenticated;
GRANT ALL ON public.event_requirements, public.event_requirement_completions TO service_role;

CREATE FUNCTION public.current_profile_can_read_event_requirements(p_org_id uuid, p_event_id uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.events e
    JOIN public.event_participations p
      ON p.org_id = e.org_id AND p.event_id = e.id
    WHERE e.org_id = p_org_id
      AND e.id = p_event_id
      AND e.status IN ('published', 'archived')
      AND p.profile_id = ANY(public.current_profile_ids_in_org(p_org_id))
  );
$$;
REVOKE ALL ON FUNCTION public.current_profile_can_read_event_requirements(uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.current_profile_can_read_event_requirements(uuid, uuid) TO authenticated, service_role;

CREATE POLICY event_requirements_select_participant_or_admin ON public.event_requirements
FOR SELECT TO authenticated USING (
  public.current_is_org_admin(org_id)
  OR public.current_profile_can_read_event_requirements(org_id, event_id)
);

CREATE POLICY event_requirement_completions_select_self_or_admin ON public.event_requirement_completions
FOR SELECT TO authenticated USING (
  profile_id = ANY(public.current_profile_ids_in_org(org_id))
  OR public.current_is_org_admin(org_id)
);

COMMENT ON TABLE public.event_requirements IS
  'Event-specific immutable-in-use snapshot of an organization checklist template; edit by versioning the snapshot.';
COMMENT ON TABLE public.event_requirement_completions IS
  'Current completion evidence for one requirement version and same-event participant; writes use authorized server domain functions.';
