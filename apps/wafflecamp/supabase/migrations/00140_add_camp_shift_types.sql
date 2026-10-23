-- Add camp infrastructure shift types to match the camp shift roles from migration 00139
INSERT INTO shift_types (name, description, duration_hours) VALUES
  ('Water', 'Water delivery and distribution', 2),
  ('Pump Trucks', 'Grey/black water pump truck operations', 2),
  ('Placement', 'Camp placement and setup assistance', 3),
  ('Power Hookup', 'Electrical power hookup and distribution', 2),
  ('Burn Barrel', 'Burn barrel management and fire safety', 2),
  ('Compost/Recycling', 'Compost and recycling station management', 2)
ON CONFLICT DO NOTHING;
