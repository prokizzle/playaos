-- Enable fuzzystrmatch for Levenshtein-based member deduplication (PLA-345)
-- Complements pg_trgm (PLA-338) which handles trigram similarity search.
-- fuzzystrmatch adds levenshtein(), soundex(), and metaphone() functions.
CREATE EXTENSION IF NOT EXISTS fuzzystrmatch;

-- Returns all profile pairs within an org whose full name (first last)
-- differs by at most 2 edits (Levenshtein). Distance 0 = identical names;
-- distance 1–2 = likely typos or nickname variants ("John" vs "Jon").
--
-- O(n²) within org — safe for typical camp sizes (<1000 members). For orgs
-- approaching 10k+ members, consider a pg_cron nightly materialized cache.
--
-- Uses levenshtein_less_equal to short-circuit computation when distance > 2,
-- avoiding the full O(m*n) DP table for clearly non-duplicate pairs.
CREATE OR REPLACE FUNCTION find_potential_member_duplicates(p_org_id uuid)
RETURNS TABLE (
  profile_id_a  uuid,
  profile_id_b  uuid,
  name_a        text,
  name_b        text,
  distance      int
)
LANGUAGE sql STABLE PARALLEL SAFE AS $$
  SELECT
    a.id                                                                  AS profile_id_a,
    b.id                                                                  AS profile_id_b,
    lower(trim(a.first_name) || ' ' || trim(a.last_name))                AS name_a,
    lower(trim(b.first_name) || ' ' || trim(b.last_name))                AS name_b,
    levenshtein(
      lower(trim(a.first_name) || ' ' || trim(a.last_name)),
      lower(trim(b.first_name) || ' ' || trim(b.last_name))
    )                                                                     AS distance
  FROM profiles a
  JOIN profiles b ON a.org_id = b.org_id AND a.id < b.id
  WHERE a.org_id = p_org_id
    AND NOT (lower(a.first_name) = 'new' AND lower(a.last_name) = 'user')
    AND NOT (lower(b.first_name) = 'new' AND lower(b.last_name) = 'user')
    AND levenshtein_less_equal(
      lower(trim(a.first_name) || ' ' || trim(a.last_name)),
      lower(trim(b.first_name) || ' ' || trim(b.last_name)),
      2
    ) <= 2
  ORDER BY distance ASC, name_a ASC;
$$;

-- Restrict access: this function exposes profile IDs and names; limit to service_role.
REVOKE ALL ON FUNCTION find_potential_member_duplicates(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION find_potential_member_duplicates(uuid) TO service_role;
