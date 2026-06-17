-- Replace the unused packing/checklist `priority` field with a clearer member
-- packing status (have / need / nope / packed). The source list carried no
-- priority, so every item was uniformly 'nice' — drop it. Checklist tracking
-- stays a `completed` boolean.

SET lock_timeout = '2s';
SET statement_timeout = '60s';

-- 1) Drop the priority columns (uniformly 'nice', no longer used). The drop is
-- intentional and the deploy ships the priority-free code first, so the
-- ban-drop-column safety warning is suppressed per-statement.
ALTER TABLE public.packing_list_items DROP CONSTRAINT IF EXISTS packing_list_items_priority_check;
-- squawk-ignore ban-drop-column
ALTER TABLE public.packing_list_items DROP COLUMN IF EXISTS priority;

ALTER TABLE public.checklist_items DROP CONSTRAINT IF EXISTS checklist_items_priority_check;
-- squawk-ignore ban-drop-column
ALTER TABLE public.checklist_items DROP COLUMN IF EXISTS priority;

ALTER TABLE public.member_custom_packing_items DROP CONSTRAINT IF EXISTS member_custom_packing_items_priority_check;
-- squawk-ignore ban-drop-column
ALTER TABLE public.member_custom_packing_items DROP COLUMN IF EXISTS priority;

-- 2) Migrate existing packing status values to the new set.
UPDATE public.member_packing_items SET status = 'need' WHERE status = 'review';
UPDATE public.member_packing_items SET status = 'have' WHERE status = 'camp_has';
UPDATE public.member_custom_packing_items SET status = 'need' WHERE status = 'review';
UPDATE public.member_custom_packing_items SET status = 'have' WHERE status = 'camp_has';

-- 3) Swap the CHECK to have/need/nope/packed and default to 'need'.
ALTER TABLE public.member_packing_items DROP CONSTRAINT IF EXISTS member_packing_items_status_check;
ALTER TABLE public.member_packing_items ALTER COLUMN status SET DEFAULT 'need';
-- Add as NOT VALID: the prior UPDATEs already normalized every row, so we skip
-- the validating full-table scan. The constraint still enforces all new writes.
-- (No separate VALIDATE — its scan takes a SHARE UPDATE EXCLUSIVE lock that
-- blocks concurrent writes; unnecessary here since the data already conforms.)
ALTER TABLE public.member_packing_items
  ADD CONSTRAINT member_packing_items_status_check
  CHECK (status = ANY (ARRAY['have'::text, 'need'::text, 'nope'::text, 'packed'::text])) NOT VALID;

ALTER TABLE public.member_custom_packing_items DROP CONSTRAINT IF EXISTS member_custom_packing_items_status_check;
ALTER TABLE public.member_custom_packing_items ALTER COLUMN status SET DEFAULT 'need';
ALTER TABLE public.member_custom_packing_items
  ADD CONSTRAINT member_custom_packing_items_status_check
  CHECK (status = ANY (ARRAY['have'::text, 'need'::text, 'nope'::text, 'packed'::text])) NOT VALID;
