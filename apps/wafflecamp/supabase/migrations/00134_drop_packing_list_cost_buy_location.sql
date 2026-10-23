-- Drop cost and buy_location columns from packing list tables
-- Users requested removal of these columns from the packing list feature

ALTER TABLE packing_list_items DROP COLUMN IF EXISTS cost;
ALTER TABLE packing_list_items DROP COLUMN IF EXISTS buy_location;

ALTER TABLE member_custom_packing_items DROP COLUMN IF EXISTS cost;
ALTER TABLE member_custom_packing_items DROP COLUMN IF EXISTS buy_location;
