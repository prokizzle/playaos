-- PLA-346: short public-facing IDs via pg_hashids.
-- Salt is NOT hardcoded — set at session/runtime from PG_HASHIDS_SALT
-- (app sets: SELECT set_config('app.pg_hashids_salt', $1, true)).
-- See packages/db/src/hashids.ts and docs/runbooks/pg-hashids.md.

SET lock_timeout = '2s';
SET statement_timeout = '20s';

CREATE EXTENSION IF NOT EXISTS pg_hashids;

-- Project wrappers: require app.pg_hashids_salt (min length 8).
CREATE OR REPLACE FUNCTION public.playaos_id_encode(p_id bigint)
RETURNS text
LANGUAGE plpgsql
STABLE
SET search_path TO ''
AS $$
DECLARE
  v_salt text := current_setting('app.pg_hashids_salt', true);
BEGIN
  IF v_salt IS NULL OR length(v_salt) < 8 THEN
    RAISE EXCEPTION 'app.pg_hashids_salt is not set (load PG_HASHIDS_SALT via set_config)';
  END IF;
  -- min length 6, URL-safe alphabet is the pg_hashids default
  RETURN public.id_encode(p_id, v_salt, 6);
END;
$$;

CREATE OR REPLACE FUNCTION public.playaos_id_decode(p_hash text)
RETURNS bigint
LANGUAGE plpgsql
STABLE
SET search_path TO ''
AS $$
DECLARE
  v_salt text := current_setting('app.pg_hashids_salt', true);
  v_arr bigint[];
BEGIN
  IF v_salt IS NULL OR length(v_salt) < 8 THEN
    RAISE EXCEPTION 'app.pg_hashids_salt is not set (load PG_HASHIDS_SALT via set_config)';
  END IF;
  v_arr := public.id_decode(p_hash, v_salt, 6);
  IF v_arr IS NULL OR array_length(v_arr, 1) IS NULL THEN
    RETURN NULL;
  END IF;
  RETURN v_arr[1];
END;
$$;

COMMENT ON FUNCTION public.playaos_id_encode(bigint) IS
  'PLA-346: Hashids encode with project salt from app.pg_hashids_salt (PG_HASHIDS_SALT).';
COMMENT ON FUNCTION public.playaos_id_decode(text) IS
  'PLA-346: Hashids decode with project salt from app.pg_hashids_salt (PG_HASHIDS_SALT).';

REVOKE ALL ON FUNCTION public.playaos_id_encode(bigint) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.playaos_id_decode(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.playaos_id_encode(bigint) TO service_role, authenticated;
GRANT EXECUTE ON FUNCTION public.playaos_id_decode(text) TO service_role, authenticated;

-- Surrogate integer for shareable shift links (UUID PK retained).
-- Sequence + DEFAULT (not GENERATED) to avoid table rewrite lock squawk.
CREATE SEQUENCE IF NOT EXISTS public.shifts_public_code_seq;

ALTER TABLE public.shifts
  ADD COLUMN IF NOT EXISTS public_code bigint;

UPDATE public.shifts
SET public_code = nextval('public.shifts_public_code_seq')
WHERE public_code IS NULL;

ALTER TABLE public.shifts
  ALTER COLUMN public_code SET DEFAULT nextval('public.shifts_public_code_seq');

-- Leave NULL-able for existing rows to avoid AccessExclusive rewrite (squawk).
-- New inserts get a default; backfill UPDATE above filled historical rows.

ALTER SEQUENCE public.shifts_public_code_seq OWNED BY public.shifts.public_code;

-- squawk-ignore require-concurrent-index-creation
CREATE UNIQUE INDEX IF NOT EXISTS idx_shifts_public_code ON public.shifts (public_code);

COMMENT ON COLUMN public.shifts.public_code IS
  'PLA-346: integer for short hashid share URLs (/s/{hash}).';
