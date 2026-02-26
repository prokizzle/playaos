-- Add camp infrastructure shift roles to shift_signups.role CHECK constraint.
-- Kitchen/service roles: lead, grill_master, batter_maker, fluffer, volunteer
-- New camp roles: water, pump_trucks, placement, power_hookup, burn_barrel, compost_recycling

ALTER TABLE shift_signups
DROP CONSTRAINT IF EXISTS shift_signups_role_check;

ALTER TABLE shift_signups
ADD CONSTRAINT shift_signups_role_check
CHECK (role IN (
  'lead', 'grill_master', 'batter_maker', 'fluffer', 'volunteer',
  'water', 'pump_trucks', 'placement', 'power_hookup', 'burn_barrel', 'compost_recycling'
));

COMMENT ON COLUMN shift_signups.role IS 'Role within the shift. Kitchen roles: lead, grill_master, batter_maker, fluffer, volunteer. Camp roles: water, pump_trucks, placement, power_hookup, burn_barrel, compost_recycling';
