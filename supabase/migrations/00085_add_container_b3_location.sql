-- Add container_b3 to inventory_location enum
-- UI already references this value but it was missing from the database type
ALTER TYPE inventory_location ADD VALUE 'container_b3' AFTER 'container_b2';
