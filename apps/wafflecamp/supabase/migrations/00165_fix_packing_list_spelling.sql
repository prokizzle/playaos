-- Fix spelling errors in packing list seed data (flagged in PR #14 review)

UPDATE packing_list_items SET name = replace(name, 'alternitive', 'alternative') WHERE name LIKE '%alternitive%';
UPDATE packing_list_items SET name = replace(name, 'Vehical', 'Vehicle') WHERE name LIKE '%Vehical%';
UPDATE packing_list_items SET notes = replace(notes, 'vehical', 'vehicle') WHERE notes LIKE '%vehical%';
UPDATE packing_list_items SET notes = replace(notes, 'limations', 'limitations') WHERE notes LIKE '%limations%';
UPDATE packing_list_items SET notes = replace(notes, 'one''s that allow', 'ones that allow') WHERE notes LIKE '%one''s that allow%';
UPDATE packing_list_items SET notes = replace(notes, 'pares', 'pairs') WHERE notes LIKE '%pares%';
UPDATE packing_list_items SET notes = replace(notes, 'tiered feet', 'tired feet') WHERE notes LIKE '%tiered feet%';
UPDATE packing_list_items SET notes = replace(notes, 'recomenteded', 'recommended') WHERE notes LIKE '%recomenteded%';
UPDATE packing_list_items SET notes = replace(notes, 'preteen packs', 'protein packs') WHERE notes LIKE '%preteen packs%';
UPDATE packing_list_items SET notes = replace(notes, 'blanance', 'balance') WHERE notes LIKE '%blanance%';
UPDATE packing_list_items SET notes = replace(notes, 'oppoion', 'opinion') WHERE notes LIKE '%oppoion%';
UPDATE packing_list_items SET notes = replace(notes, 'dehidrated', 'dehydrated') WHERE notes LIKE '%dehidrated%';
UPDATE packing_list_items SET notes = replace(notes, 'carring', 'carrying') WHERE notes LIKE '%carring%';
UPDATE packing_list_items SET notes = replace(notes, 'dehidration', 'dehydration') WHERE notes LIKE '%dehidration%';
UPDATE packing_list_items SET notes = replace(notes, 'hidration', 'hydration') WHERE notes LIKE '%hidration%';
UPDATE packing_list_items SET name = replace(name, 'extentions', 'extensions') WHERE name LIKE '%extentions%';
UPDATE packing_list_items SET notes = replace(notes, 'Extentions', 'Extensions') WHERE notes LIKE '%Extentions%';
UPDATE packing_list_items SET notes = replace(notes, 'wripping', 'wrapping') WHERE notes LIKE '%wripping%';
UPDATE packing_list_items SET notes = replace(notes, 'tyred', 'tried') WHERE notes LIKE '%tyred%';
UPDATE packing_list_items SET notes = replace(notes, 'imporant', 'important') WHERE notes LIKE '%imporant%';
