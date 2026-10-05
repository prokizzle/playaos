-- PLA-1340: waffles parity for the member checklist.
--
-- The waffles `checklist_items` row carries a `priority` (`must|nice|optional|na`)
-- that the member checklist sorts by and renders as a badge. playa-os dropped it
-- in the port, so the camp-facing API could not serve the list faithfully.
--
-- Nullable with no default: existing rows stay NULL and the UI treats NULL as
-- 'nice' (same as the packing-list tables' default), so this is additive.
ALTER TABLE "public"."checklist_items"
  ADD COLUMN "priority" text;

ALTER TABLE "public"."checklist_items"
  ADD CONSTRAINT "checklist_items_priority_check"
  CHECK ("priority" IS NULL OR "priority" IN ('must', 'nice', 'optional', 'na'));
