-- Restore `camp_has` as a packing status: "camp provides this; I don't need to bring it."
-- Partially revises ADR-036 (which migrated camp_has → have). See ADR-073.
--
-- Widening CHECK only (superset of prior values). Add as NOT VALID so we skip a
-- blocking full-table validate scan; new writes are still enforced immediately.

SET lock_timeout = '2s';
SET statement_timeout = '60s';

-- Composed personal status store (MCP + dashboard packing).
ALTER TABLE public.packing_item_status DROP CONSTRAINT IF EXISTS packing_item_status_status_check;
ALTER TABLE public.packing_item_status
  ADD CONSTRAINT packing_item_status_status_check
  CHECK (status = ANY (ARRAY['have','need','nope','packed','camp_has']::text[])) NOT VALID;

-- Legacy portal member packing tables (still written by /member/packing).
ALTER TABLE public.member_packing_items DROP CONSTRAINT IF EXISTS member_packing_items_status_check;
ALTER TABLE public.member_packing_items
  ADD CONSTRAINT member_packing_items_status_check
  CHECK (status = ANY (ARRAY['have'::text, 'need'::text, 'nope'::text, 'packed'::text, 'camp_has'::text])) NOT VALID;

ALTER TABLE public.member_custom_packing_items DROP CONSTRAINT IF EXISTS member_custom_packing_items_status_check;
ALTER TABLE public.member_custom_packing_items
  ADD CONSTRAINT member_custom_packing_items_status_check
  CHECK (status = ANY (ARRAY['have'::text, 'need'::text, 'nope'::text, 'packed'::text, 'camp_has'::text])) NOT VALID;
