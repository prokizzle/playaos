-- ADR-128 / playa-0i3qp.2.3.2.3: scope preparation and meal operations to canonical events.
-- Checklist, commitment, add-on, and organization catalog definitions remain reusable at org scope.
-- This transactional contract migration bounds lock waits to 2s; legacy annual rows remain valid.
-- Composite UNIQUE targets cannot be created concurrently or marked NOT VALID.
-- squawk-ignore-file require-concurrent-index-creation,disallowed-unique-constraint,constraint-missing-not-valid,adding-foreign-key-constraint,ban-drop-not-null
SET lock_timeout = '2s';
SET statement_timeout = '10min';

ALTER TABLE public.checklist_categories
  ADD CONSTRAINT checklist_categories_org_id_id_key UNIQUE (org_id, id);
ALTER TABLE public.checklist_items
  ADD CONSTRAINT checklist_items_org_id_id_key UNIQUE (org_id, id),
  DROP CONSTRAINT checklist_items_category_id_fkey,
  ADD CONSTRAINT checklist_items_category_same_org_fkey
    FOREIGN KEY (org_id, category_id) REFERENCES public.checklist_categories(org_id, id) ON DELETE CASCADE;

ALTER TABLE public.member_checklist_progress
  ADD COLUMN event_id uuid,
  ALTER COLUMN year DROP NOT NULL,
  ADD CONSTRAINT member_checklist_progress_event_same_org_fkey
    FOREIGN KEY (org_id, event_id) REFERENCES public.events(org_id, id),
  DROP CONSTRAINT member_checklist_progress_item_id_fkey,
  ADD CONSTRAINT member_checklist_progress_item_same_org_fkey
    FOREIGN KEY (org_id, item_id) REFERENCES public.checklist_items(org_id, id) ON DELETE CASCADE,
  DROP CONSTRAINT member_checklist_progress_user_id_fkey,
  ADD CONSTRAINT member_checklist_progress_user_same_org_fkey
    FOREIGN KEY (org_id, user_id) REFERENCES public.profiles(org_id, id) ON DELETE CASCADE,
  ADD CONSTRAINT member_checklist_progress_participant_same_event_fkey
    FOREIGN KEY (org_id, event_id, user_id)
    REFERENCES public.event_participations(org_id, event_id, profile_id) ON DELETE CASCADE,
  ADD CONSTRAINT member_checklist_progress_legacy_year_required CHECK (event_id IS NOT NULL OR year IS NOT NULL);
ALTER TABLE public.member_checklist_progress
  DROP CONSTRAINT member_checklist_progress_user_id_item_id_year_key;
CREATE UNIQUE INDEX member_checklist_progress_legacy_key
  ON public.member_checklist_progress (org_id, user_id, item_id, year) WHERE event_id IS NULL;
CREATE UNIQUE INDEX member_checklist_progress_event_key
  ON public.member_checklist_progress (org_id, event_id, user_id, item_id) WHERE event_id IS NOT NULL;

ALTER TABLE public.member_custom_checklist_items
  ADD COLUMN event_id uuid,
  ALTER COLUMN year DROP NOT NULL,
  DROP CONSTRAINT member_custom_checklist_items_category_id_fkey,
  ADD CONSTRAINT member_custom_checklist_items_category_same_org_fkey
    FOREIGN KEY (org_id, category_id) REFERENCES public.checklist_categories(org_id, id) ON DELETE CASCADE,
  DROP CONSTRAINT member_custom_checklist_items_user_id_fkey,
  ADD CONSTRAINT member_custom_checklist_items_user_same_org_fkey
    FOREIGN KEY (org_id, user_id) REFERENCES public.profiles(org_id, id) ON DELETE CASCADE,
  ADD CONSTRAINT member_custom_checklist_items_event_same_org_fkey
    FOREIGN KEY (org_id, event_id) REFERENCES public.events(org_id, id),
  ADD CONSTRAINT member_custom_checklist_items_participant_same_event_fkey
    FOREIGN KEY (org_id, event_id, user_id)
    REFERENCES public.event_participations(org_id, event_id, profile_id) ON DELETE CASCADE,
  ADD CONSTRAINT member_custom_checklist_items_legacy_year_required CHECK (event_id IS NOT NULL OR year IS NOT NULL);
CREATE UNIQUE INDEX member_custom_checklist_items_event_key
  ON public.member_custom_checklist_items (org_id, event_id, user_id, category_id, name) WHERE event_id IS NOT NULL;

-- A NULL year marks an org-owned reusable definition; non-null years retain historical catalogs.
ALTER TABLE public.commitments ALTER COLUMN year DROP NOT NULL;
ALTER TABLE public.commitments DROP CONSTRAINT commitments_org_id_name_year_key;
CREATE UNIQUE INDEX commitments_legacy_org_name_year_key
  ON public.commitments (org_id, name, year) WHERE year IS NOT NULL;
CREATE UNIQUE INDEX commitments_reusable_org_name_key
  ON public.commitments (org_id, name) WHERE year IS NULL;

ALTER TABLE public.member_commitments
  ADD COLUMN event_id uuid,
  ALTER COLUMN year DROP NOT NULL,
  DROP CONSTRAINT member_commitments_member_id_fkey,
  ADD CONSTRAINT member_commitments_member_same_org_fkey
    FOREIGN KEY (org_id, member_id) REFERENCES public.profiles(org_id, id) ON DELETE CASCADE,
  ADD CONSTRAINT member_commitments_event_same_org_fkey
    FOREIGN KEY (org_id, event_id) REFERENCES public.events(org_id, id),
  ADD CONSTRAINT member_commitments_participant_same_event_fkey
    FOREIGN KEY (org_id, event_id, member_id)
    REFERENCES public.event_participations(org_id, event_id, profile_id) ON DELETE CASCADE,
  ADD CONSTRAINT member_commitments_legacy_year_required CHECK (event_id IS NOT NULL OR year IS NOT NULL);
ALTER TABLE public.member_commitments DROP CONSTRAINT member_commitments_member_id_commitment_id_year_key;
CREATE UNIQUE INDEX member_commitments_legacy_key
  ON public.member_commitments (org_id, member_id, commitment_id, year) WHERE event_id IS NULL;
CREATE UNIQUE INDEX member_commitments_event_key
  ON public.member_commitments (org_id, event_id, member_id, commitment_id) WHERE event_id IS NOT NULL;

ALTER TABLE public.add_ons ALTER COLUMN year DROP NOT NULL;
ALTER TABLE public.add_ons DROP CONSTRAINT add_ons_org_id_name_year_key;
CREATE UNIQUE INDEX add_ons_legacy_org_name_year_key
  ON public.add_ons (org_id, name, year) WHERE year IS NOT NULL;
CREATE UNIQUE INDEX add_ons_reusable_org_name_key
  ON public.add_ons (org_id, name) WHERE year IS NULL;

ALTER TABLE public.member_add_ons
  ADD COLUMN event_id uuid,
  ALTER COLUMN year DROP NOT NULL,
  DROP CONSTRAINT member_add_ons_member_id_fkey,
  ADD CONSTRAINT member_add_ons_member_same_org_fkey
    FOREIGN KEY (org_id, member_id) REFERENCES public.profiles(org_id, id) ON DELETE CASCADE,
  ADD CONSTRAINT member_add_ons_event_same_org_fkey
    FOREIGN KEY (org_id, event_id) REFERENCES public.events(org_id, id),
  ADD CONSTRAINT member_add_ons_participant_same_event_fkey
    FOREIGN KEY (org_id, event_id, member_id)
    REFERENCES public.event_participations(org_id, event_id, profile_id) ON DELETE CASCADE,
  ADD CONSTRAINT member_add_ons_legacy_year_required CHECK (event_id IS NOT NULL OR year IS NOT NULL);
ALTER TABLE public.member_add_ons DROP CONSTRAINT member_add_ons_member_id_add_on_id_year_key;
CREATE UNIQUE INDEX member_add_ons_legacy_key
  ON public.member_add_ons (org_id, member_id, add_on_id, year) WHERE event_id IS NULL;
CREATE UNIQUE INDEX member_add_ons_event_key
  ON public.member_add_ons (org_id, event_id, member_id, add_on_id) WHERE event_id IS NOT NULL;

ALTER TABLE public.tasks
  ADD COLUMN event_id uuid,
  ALTER COLUMN year DROP NOT NULL,
  ALTER COLUMN year DROP DEFAULT,
  ADD CONSTRAINT tasks_org_id_id_key UNIQUE (org_id, id),
  ADD CONSTRAINT tasks_org_event_id_key UNIQUE (org_id, event_id, id),
  ADD CONSTRAINT tasks_event_same_org_fkey FOREIGN KEY (org_id, event_id) REFERENCES public.events(org_id, id),
  ADD CONSTRAINT tasks_legacy_year_required CHECK (event_id IS NOT NULL OR year IS NOT NULL),
  DROP CONSTRAINT tasks_parent_task_id_fkey,
  ADD CONSTRAINT tasks_parent_same_org_fkey
    FOREIGN KEY (org_id, parent_task_id) REFERENCES public.tasks(org_id, id) ON DELETE CASCADE,
  ADD CONSTRAINT tasks_parent_same_event_fkey
    FOREIGN KEY (org_id, event_id, parent_task_id) REFERENCES public.tasks(org_id, event_id, id)
    ON UPDATE CASCADE ON DELETE CASCADE,
  DROP CONSTRAINT tasks_assignee_id_fkey,
  ADD CONSTRAINT tasks_assignee_same_org_fkey
    FOREIGN KEY (org_id, assignee_id) REFERENCES public.profiles(org_id, id),
  ADD CONSTRAINT tasks_assignee_participant_same_event_fkey
    FOREIGN KEY (org_id, event_id, assignee_id)
    REFERENCES public.event_participations(org_id, event_id, profile_id),
  DROP CONSTRAINT tasks_completed_by_fkey,
  ADD CONSTRAINT tasks_completed_by_same_org_fkey
    FOREIGN KEY (org_id, completed_by) REFERENCES public.profiles(org_id, id);

ALTER TABLE public.task_comments
  ADD COLUMN event_id uuid,
  ADD CONSTRAINT task_comments_event_same_org_fkey
    FOREIGN KEY (org_id, event_id) REFERENCES public.events(org_id, id),
  DROP CONSTRAINT task_comments_task_id_fkey,
  ADD CONSTRAINT task_comments_task_same_org_fkey
    FOREIGN KEY (org_id, task_id) REFERENCES public.tasks(org_id, id) ON DELETE CASCADE,
  ADD CONSTRAINT task_comments_task_same_event_fkey
    FOREIGN KEY (org_id, event_id, task_id) REFERENCES public.tasks(org_id, event_id, id)
    ON UPDATE CASCADE ON DELETE CASCADE,
  DROP CONSTRAINT task_comments_user_id_fkey,
  ADD CONSTRAINT task_comments_user_same_org_fkey
    FOREIGN KEY (org_id, user_id) REFERENCES public.profiles(org_id, id),
  ADD CONSTRAINT task_comments_participant_same_event_fkey
    FOREIGN KEY (org_id, event_id, user_id)
    REFERENCES public.event_participations(org_id, event_id, profile_id);

ALTER TABLE public.menu_items
  ADD COLUMN event_id uuid,
  ALTER COLUMN year DROP NOT NULL,
  ALTER COLUMN year DROP DEFAULT,
  ADD CONSTRAINT menu_items_org_id_id_key UNIQUE (org_id, id),
  ADD CONSTRAINT menu_items_org_event_id_key UNIQUE (org_id, event_id, id),
  ADD CONSTRAINT menu_items_event_same_org_fkey FOREIGN KEY (org_id, event_id) REFERENCES public.events(org_id, id),
  ADD CONSTRAINT menu_items_legacy_year_required CHECK (event_id IS NOT NULL OR year IS NOT NULL),
  DROP CONSTRAINT menu_items_created_by_fkey,
  ADD CONSTRAINT menu_items_created_by_same_org_fkey
    FOREIGN KEY (org_id, created_by) REFERENCES public.profiles(org_id, id);

ALTER TABLE public.menu_ingredients
  ADD COLUMN event_id uuid,
  ADD CONSTRAINT menu_ingredients_event_same_org_fkey
    FOREIGN KEY (org_id, event_id) REFERENCES public.events(org_id, id),
  DROP CONSTRAINT menu_ingredients_menu_item_id_fkey,
  ADD CONSTRAINT menu_ingredients_menu_item_same_org_fkey
    FOREIGN KEY (org_id, menu_item_id) REFERENCES public.menu_items(org_id, id) ON DELETE CASCADE,
  ADD CONSTRAINT menu_ingredients_menu_item_same_event_fkey
    FOREIGN KEY (org_id, event_id, menu_item_id)
    REFERENCES public.menu_items(org_id, event_id, id) ON UPDATE CASCADE ON DELETE CASCADE;

ALTER TABLE public.kitchen_daily_notes
  ADD COLUMN event_id uuid,
  ALTER COLUMN year DROP NOT NULL,
  ALTER COLUMN year DROP DEFAULT,
  ADD CONSTRAINT kitchen_daily_notes_event_same_org_fkey
    FOREIGN KEY (org_id, event_id) REFERENCES public.events(org_id, id),
  ADD CONSTRAINT kitchen_daily_notes_legacy_year_required CHECK (event_id IS NOT NULL OR year IS NOT NULL),
  DROP CONSTRAINT kitchen_daily_notes_org_id_year_date_key;
CREATE UNIQUE INDEX kitchen_daily_notes_legacy_org_year_date_key
  ON public.kitchen_daily_notes (org_id, year, date) WHERE event_id IS NULL;
CREATE UNIQUE INDEX kitchen_daily_notes_event_date_key
  ON public.kitchen_daily_notes (org_id, event_id, date) WHERE event_id IS NOT NULL;

CREATE INDEX member_commitments_org_event_idx ON public.member_commitments (org_id, event_id, member_id);
CREATE INDEX member_add_ons_org_event_idx ON public.member_add_ons (org_id, event_id, member_id);
CREATE INDEX tasks_org_event_status_idx ON public.tasks (org_id, event_id, status);
CREATE INDEX task_comments_org_event_idx ON public.task_comments (org_id, event_id, task_id);
CREATE INDEX menu_items_org_event_date_idx ON public.menu_items (org_id, event_id, date);
CREATE INDEX kitchen_daily_notes_org_event_idx ON public.kitchen_daily_notes (org_id, event_id, date);

-- Composite foreign keys skip validation when their nullable event key is NULL. These guards
-- make NULL mean legacy-only: it cannot be used to attach a child to an event-owned parent.
CREATE FUNCTION public.guard_task_parent_event_scope()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  parent_event_id uuid;
BEGIN
  IF NEW.parent_task_id IS NULL THEN
    RETURN NEW;
  END IF;
  SELECT parent.event_id INTO parent_event_id
  FROM public.tasks parent
  WHERE parent.org_id = NEW.org_id AND parent.id = NEW.parent_task_id;
  IF parent_event_id IS DISTINCT FROM NEW.event_id THEN
    RAISE EXCEPTION 'Task % must share its parent task event', NEW.id
      USING ERRCODE = '23514', CONSTRAINT = 'tasks_parent_same_event_fkey';
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.guard_task_parent_event_scope() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER tasks_parent_event_scope_guard
  BEFORE INSERT OR UPDATE OF org_id, event_id, parent_task_id ON public.tasks
  FOR EACH ROW EXECUTE FUNCTION public.guard_task_parent_event_scope();

CREATE FUNCTION public.guard_task_comment_event_scope()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  parent_event_id uuid;
BEGIN
  SELECT parent.event_id INTO parent_event_id
  FROM public.tasks parent
  WHERE parent.org_id = NEW.org_id AND parent.id = NEW.task_id;
  IF parent_event_id IS DISTINCT FROM NEW.event_id THEN
    RAISE EXCEPTION 'Task comment % must share its parent task event', NEW.id
      USING ERRCODE = '23514', CONSTRAINT = 'task_comments_task_same_event_fkey';
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.guard_task_comment_event_scope() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER task_comments_event_scope_guard
  BEFORE INSERT OR UPDATE OF org_id, event_id, task_id ON public.task_comments
  FOR EACH ROW EXECUTE FUNCTION public.guard_task_comment_event_scope();

CREATE FUNCTION public.guard_menu_ingredient_event_scope()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  parent_event_id uuid;
BEGIN
  SELECT parent.event_id INTO parent_event_id
  FROM public.menu_items parent
  WHERE parent.org_id = NEW.org_id AND parent.id = NEW.menu_item_id;
  IF parent_event_id IS DISTINCT FROM NEW.event_id THEN
    RAISE EXCEPTION 'Menu ingredient % must share its parent menu event', NEW.id
      USING ERRCODE = '23514', CONSTRAINT = 'menu_ingredients_menu_item_same_event_fkey';
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.guard_menu_ingredient_event_scope() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER menu_ingredients_event_scope_guard
  BEFORE INSERT OR UPDATE OF org_id, event_id, menu_item_id ON public.menu_ingredients
  FOR EACH ROW EXECUTE FUNCTION public.guard_menu_ingredient_event_scope();

CREATE FUNCTION public.sync_task_child_event_scope()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF NEW.event_id IS DISTINCT FROM OLD.event_id THEN
    UPDATE public.tasks child SET event_id = NEW.event_id
    WHERE child.org_id = NEW.org_id AND child.parent_task_id = NEW.id
      AND child.event_id IS DISTINCT FROM NEW.event_id;
    UPDATE public.task_comments comment SET event_id = NEW.event_id
    WHERE comment.org_id = NEW.org_id AND comment.task_id = NEW.id
      AND comment.event_id IS DISTINCT FROM NEW.event_id;
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.sync_task_child_event_scope() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER tasks_sync_child_event_scope
  AFTER UPDATE OF event_id ON public.tasks
  FOR EACH ROW EXECUTE FUNCTION public.sync_task_child_event_scope();

CREATE FUNCTION public.sync_menu_ingredient_event_scope()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF NEW.event_id IS DISTINCT FROM OLD.event_id THEN
    UPDATE public.menu_ingredients ingredient SET event_id = NEW.event_id
    WHERE ingredient.org_id = NEW.org_id AND ingredient.menu_item_id = NEW.id
      AND ingredient.event_id IS DISTINCT FROM NEW.event_id;
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.sync_menu_ingredient_event_scope() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER menu_items_sync_ingredient_event_scope
  AFTER UPDATE OF event_id ON public.menu_items
  FOR EACH ROW EXECUTE FUNCTION public.sync_menu_ingredient_event_scope();
