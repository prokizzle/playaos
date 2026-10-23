-- Add kitchen-specific fields to menu_items for better planning

ALTER TABLE menu_items 
ADD COLUMN IF NOT EXISTS station_assignment TEXT,
ADD COLUMN IF NOT EXISTS lead_assignment TEXT,
ADD COLUMN IF NOT EXISTS prep_notes TEXT;

COMMENT ON COLUMN menu_items.station_assignment IS 'Kitchen station (grill, prep, dish, vegetables, dessert, drinks, lead)';
COMMENT ON COLUMN menu_items.lead_assignment IS 'Lead cook assigned to this dish/meal';
COMMENT ON COLUMN menu_items.prep_notes IS 'Prep instructions, timing, special considerations';
