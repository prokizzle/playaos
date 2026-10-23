-- Seed infrastructure inventory: power distribution and tables

INSERT INTO inventory_items (name, category, location, quantity_on_hand, quantity_needed, need_to_purchase, notes) VALUES
  ('50ft x 50 Amp Cables', 'power', 'container_b1', 28, 0, false, '28 count.'),
  ('100ft x 50 Amp Cables', 'power', 'container_b1', 2, 0, false, '2 count.'),
  ('50ft x 5-Wire (200 Amp) Cable', 'power', 'container_b1', 17, 0, false, '17 count — 850ft total.'),
  ('Spider Box (6x 15 Amp Outputs)', 'power', 'container_b1', 14, 0, false, '14 count.'),
  ('Distro Box (5x 50 Amp Output)', 'power', 'container_b1', 1, 0, false, '1 count.'),
  ('Tables - Large Plastic', 'infrastructure', 'container_b2', 41, 0, false, '41 count.'),
  ('Tables - Small Plastic', 'infrastructure', 'container_b2', 4, 0, false, '4 count.'),
  ('Tables - Stainless Steel', 'infrastructure', 'chilly', 5, 0, false, '5 count.');
