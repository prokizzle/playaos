-- Remove specific store names (Amazon, Target) from packing list items
-- Users requested removal of preset "where to shop" suggestions
UPDATE packing_list_items
SET buy_location = NULL
WHERE buy_location IN ('Amazon', 'Target');
