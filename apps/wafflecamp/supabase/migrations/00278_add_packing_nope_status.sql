-- Add "nope" as a valid packing status for member packing items.

ALTER TABLE member_packing_items DROP CONSTRAINT IF EXISTS member_packing_items_status_check;
ALTER TABLE member_packing_items ADD CONSTRAINT member_packing_items_status_check
  CHECK (status IN ('review', 'camp_has', 'have', 'need', 'nope', 'packed'));

ALTER TABLE member_custom_packing_items DROP CONSTRAINT IF EXISTS member_custom_packing_items_status_check;
ALTER TABLE member_custom_packing_items ADD CONSTRAINT member_custom_packing_items_status_check
  CHECK (status IN ('review', 'camp_has', 'have', 'need', 'nope', 'packed'));
