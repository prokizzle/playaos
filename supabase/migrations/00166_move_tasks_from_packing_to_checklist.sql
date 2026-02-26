-- Move task-like items from packing_list_items to checklist_items
-- These are preparation tasks, not things to physically pack.

-- Add an "Arrival" category for gate/on-playa tasks
INSERT INTO checklist_categories (name, sort_order)
VALUES ('Arrival', 2)
ON CONFLICT DO NOTHING;

-- Bump Post Event sort_order to make room
UPDATE checklist_categories SET sort_order = 3 WHERE name = 'Post Event';

-- Pre Departure items (sort_order continues from existing max of 9)
INSERT INTO checklist_items (category_id, name, notes, priority, sort_order)
SELECT c.id, i.name, i.notes, i.priority, i.sort_order
FROM checklist_categories c
JOIN (VALUES
  ('Pre Departure', 'Service your vehicle and fill up tanks', 'No one wants to breakdown on the way if they can avoid it. The older your vehicle, the more important this is!', 'nice', 10),
  ('Pre Departure', 'Cover interior car surfaces with blankets, towels, and/or sheets', 'By covering all of the surfaces in your car/vehicle, you will radically reduce the time and effort cleaning your car after the event.', 'must', 11),
  ('Pre Departure', 'Refill any prescriptions you might need', NULL, 'must', 12),
  ('Pre Departure', 'Print out passes (early arrival, ticket confirmation, etc)', 'WIFI & Cell phones connectivity is getting better on the playa but don''t count on it and don''t expect others to have theirs on... go old school!', 'must', 13),
  ('Pre Departure', 'Learn your knots', 'Tie it down right the first time - learn useful knots before you go.', 'nice', 14),
  ('Pre Departure', 'Write contact info labels for your belongings', 'Put labels with your Name, Nickname & address on your camera, Camelbak, bike, back of phone, and anything you love and might get separated from! A lot of people want to give stuff back but don''t know how!', 'must', 15),
  ('Pre Departure', 'Get hair done (corn rows, extensions, etc.) 1 week before departure', 'They are done really tight and your scalp may hurt initially, better to have it relaxed before the added stress of BM.', 'optional', 16),
  ('Pre Departure', 'Read the Ten Principles of Burning Man', 'Burning Man is devoted to acts of gift giving. The value of a gift is unconditional. Gifting does not include a return or an exchange for something of equal value.', 'must', 17),
  ('Pre Departure', 'Understand food gifting permit requirements', 'Nevada State Health Department has food gifting rules at Burning Man. Camps giving out food need to know what''s up.', 'nice', 18),
  ('Arrival', 'Set car air to Recirculate at the entrance gate', 'This prevents the intake from consuming all the playa dust. Otherwise when you start the car and turn on the AC, it blows a huge plume of playa dust everywhere in the car.', 'must', 1),
  ('Post Event', 'Replace your car air filter', 'Take a new air filter for your car to replace the one full of playa dust as soon as you get off the playa. It could add lots of miles to your engine and probably lots of miles per gallon.', 'nice', 10),
  ('Post Event', 'Use drop-off centers for trash & recycling', '24 hours a day following Burning Man - separate out recycling from garbage.', 'nice', 11)
) AS i(category, name, notes, priority, sort_order)
ON c.name = i.category;

-- Renumber Pre Departure items sequentially to fix sort_order collisions
WITH numbered AS (
  SELECT i.id, ROW_NUMBER() OVER (ORDER BY i.sort_order, i.created_at) as new_sort
  FROM checklist_items i
  JOIN checklist_categories c ON c.id = i.category_id
  WHERE c.name = 'Pre Departure'
)
UPDATE checklist_items SET sort_order = numbered.new_sort
FROM numbered WHERE checklist_items.id = numbered.id;

-- Remove the moved items from packing_list_items
DELETE FROM packing_list_items WHERE name IN (
  'Before departure - service the vehicle and fill up tanks (no one wants to breakdown on the way if they can avoid it)',
  'before you leave cover interior car surfaces with blankets, towels, and/or sheets',
  'refill any prescriptions you might need',
  'Print out any passes (early arrival, ticket confirmation, etc)',
  'Know your knots',
  'Contact info labels - Name, Nickname & address for both playa and default world',
  'Hair (anyone) - color die, corn rows, dreads, braids, extensions',
  'Bartering - Stop right there & go read the Ten Principles of Burning Man',
  'Food Gifting requires permits',
  'Put car air on Reciruclate at the entrance gate sign',
  'new air filter - if taking own car.',
  'Use drop-off centers for trash & recycling'
);
