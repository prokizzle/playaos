-- Enable extensions for fuzzy name search (PLA-338)
-- pg_trgm: trigram similarity operators + GIN index support
-- unaccent: diacritic-stripping (José → Jose, Ü → U, etc.)
CREATE EXTENSION IF NOT EXISTS pg_trgm;
CREATE EXTENSION IF NOT EXISTS unaccent;

-- unaccent() is STABLE, not IMMUTABLE, so it cannot be used directly in an
-- expression index. This IMMUTABLE wrapper is the standard workaround — safe as
-- long as the unaccent dictionary never changes (true for all practical uses).
CREATE OR REPLACE FUNCTION immutable_unaccent(text)
RETURNS text
LANGUAGE sql
IMMUTABLE PARALLEL SAFE STRICT
AS $$
  SELECT public.unaccent($1::text);
$$;

-- Functional GIN trigram index on profiles.name for fuzzy member name search.
-- lower(immutable_unaccent(...)) matches the expression used in queries so
-- Postgres can use this index for word_similarity lookups.
-- Non-CONCURRENT because Supabase migrations run inside a transaction;
-- table locks are brief at our dataset size (<10k profiles per org).
CREATE INDEX IF NOT EXISTS idx_profiles_name_trgm
  ON profiles USING GIN (lower(immutable_unaccent(name)) gin_trgm_ops);
