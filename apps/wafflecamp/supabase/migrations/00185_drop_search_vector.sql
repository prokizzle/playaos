-- Drop search_vector GIN index and generated column from listings table
-- Full-text search is now handled by Algolia

DROP INDEX IF EXISTS listings_search_idx;
ALTER TABLE listings DROP COLUMN IF EXISTS search_vector;
