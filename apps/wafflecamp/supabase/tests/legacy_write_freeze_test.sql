BEGIN;
CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SELECT no_plan();

-- Disposable fixtures, also usable against a fully migrated local database.
CREATE TABLE public.freeze_probe (id integer PRIMARY KEY, owner_id uuid, value integer NOT NULL);
ALTER TABLE public.freeze_probe ENABLE ROW LEVEL SECURITY;
CREATE POLICY own_probe ON public.freeze_probe TO authenticated
  USING (owner_id = auth.uid()) WITH CHECK (owner_id = auth.uid());
CREATE POLICY anonymous_probe ON public.freeze_probe FOR INSERT TO anon WITH CHECK (true);
GRANT SELECT, INSERT, UPDATE, DELETE, TRUNCATE ON public.freeze_probe TO authenticated;
GRANT INSERT ON public.freeze_probe TO anon;
GRANT ALL ON public.freeze_probe TO service_role;
CREATE TRIGGER legacy_write_freeze BEFORE INSERT OR UPDATE OR DELETE OR TRUNCATE ON public.freeze_probe
  FOR EACH STATEMENT EXECUTE FUNCTION waffles_maintenance.guard_statement();

CREATE FUNCTION public.freeze_probe_rpc() RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = ''
  AS 'UPDATE public.freeze_probe SET value = value + 1 WHERE id = 1';
GRANT EXECUTE ON FUNCTION public.freeze_probe_rpc() TO authenticated;
CREATE FUNCTION public.freeze_probe_spoof_rpc() RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
  AS $$BEGIN
    PERFORM set_config('request.jwt.claims', '{"role":"service_role"}', true);
    UPDATE public.freeze_probe SET value = 99 WHERE id = 1;
  END;$$;
GRANT EXECUTE ON FUNCTION public.freeze_probe_spoof_rpc() TO authenticated;
CREATE FUNCTION public.freeze_probe_truncate_identity() RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = ''
  AS 'TRUNCATE auth.identities';
GRANT EXECUTE ON FUNCTION public.freeze_probe_truncate_identity() TO authenticated;

SELECT is((SELECT enabled FROM waffles_maintenance.write_freeze), false, 'migration defaults to unfrozen');

SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', '{"role":"authenticated","sub":"10000000-0000-0000-0000-000000000001"}', true);
SELECT lives_ok($$INSERT INTO public.freeze_probe VALUES (1, auth.uid(), 1)$$, 'normal member insert remains available');
SELECT lives_ok($$UPDATE public.freeze_probe SET value = 2 WHERE id = 1$$, 'normal member update remains available');
SELECT is((SELECT value FROM public.freeze_probe WHERE id = 1), 2, 'member reads remain scoped');
SELECT throws_ok($$INSERT INTO public.freeze_probe VALUES (2, '10000000-0000-0000-0000-000000000002', 1)$$,
  '42501', NULL, 'default-off guard does not weaken RLS');
SELECT throws_ok($$SELECT waffles_maintenance.set_write_freeze(false)$$, '42501', NULL, 'member cannot toggle freeze');
SELECT throws_ok($$UPDATE waffles_maintenance.write_freeze SET enabled = false$$, '42501', NULL, 'member cannot change control row');
RESET ROLE;
SELECT set_config('request.jwt.claims', '{}', true);
SELECT is(waffles_maintenance.set_write_freeze(true), true, 'operator activates complete coverage');

SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', '{"role":"authenticated","sub":"10000000-0000-0000-0000-000000000001"}', true);
SELECT throws_ok($$INSERT INTO public.freeze_probe VALUES (2, auth.uid(), 1)$$, 'PT503', NULL, 'frozen insert rejected');
SELECT throws_ok($$UPDATE public.freeze_probe SET value = 3 WHERE id = 1$$, 'PT503', NULL, 'frozen update rejected');
SELECT throws_ok($$DELETE FROM public.freeze_probe WHERE id = 1$$, 'PT503', NULL, 'frozen delete rejected');
SELECT throws_ok($$INSERT INTO public.freeze_probe VALUES (1, auth.uid(), 9) ON CONFLICT (id) DO UPDATE SET value = 9$$,
  'PT503', NULL, 'offline-style upsert rejected');
SELECT throws_ok($$SELECT public.freeze_probe_rpc()$$, 'PT503', NULL, 'security definer cannot bypass original JWT guard');
SELECT throws_ok($$SELECT public.freeze_probe_spoof_rpc()$$, 'PT503', NULL, 'security definer cannot forge a service claim to bypass connection role');
SELECT throws_ok($$SELECT public.freeze_probe_truncate_identity()$$, 'PT503', NULL, 'identity timestamp exception does not permit truncate');
SELECT throws_ok($$TRUNCATE public.freeze_probe$$, 'PT503', NULL, 'truncate rejected');
SELECT is((SELECT value FROM public.freeze_probe WHERE id = 1), 2, 'all denied writes leave data unchanged and readable');
RESET ROLE;
SET LOCAL ROLE anon;
SELECT set_config('request.jwt.claims', '{"role":"anon"}', true);
SELECT throws_ok($$INSERT INTO public.freeze_probe VALUES (3, NULL, 1)$$, 'PT503', NULL, 'anonymous submission rejected');
SELECT throws_ok($$SELECT waffles_maintenance.set_write_freeze(false)$$, '42501', NULL, 'anonymous caller cannot unfreeze');
RESET ROLE;
SET LOCAL ROLE service_role;
SELECT set_config('request.jwt.claims', '{"role":"service_role"}', true);
SELECT lives_ok($$UPDATE public.freeze_probe SET value = 4 WHERE id = 1$$, 'owned service writer remains available');
SELECT throws_ok($$SELECT waffles_maintenance.set_write_freeze(false)$$, '42501', NULL, 'service key does not grant control-plane access');
RESET ROLE;
SELECT set_config('request.jwt.claims', '{}', true);
SELECT lives_ok($$UPDATE public.freeze_probe SET value = 5 WHERE id = 1$$, 'operator remains available');
SELECT is(waffles_maintenance.set_write_freeze(false), false, 'operator disables freeze without deleting data');
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', '{"role":"authenticated","sub":"10000000-0000-0000-0000-000000000001"}', true);
SELECT lives_ok($$UPDATE public.freeze_probe SET value = 6 WHERE id = 1$$, 'member write works after rollback');
SELECT is((SELECT value FROM public.freeze_probe WHERE id = 1), 6, 'rollback preserves the original row');
RESET ROLE;
SELECT set_config('request.jwt.claims', '{}', true);

ALTER TABLE public.freeze_probe DISABLE TRIGGER legacy_write_freeze;
SELECT throws_ok($$SELECT waffles_maintenance.set_write_freeze(true)$$,
  'P0001', 'Legacy write-freeze trigger coverage is incomplete', 'disabled guard prevents activation');
ALTER TABLE public.freeze_probe ENABLE TRIGGER legacy_write_freeze;
CREATE TABLE public.freeze_unguarded (id integer);
SELECT throws_ok($$SELECT waffles_maintenance.set_write_freeze(true)$$,
  'P0001', 'Legacy write-freeze trigger coverage is incomplete', 'new unguarded table prevents activation');
DROP TABLE public.freeze_unguarded;
SELECT lives_ok($$SELECT waffles_maintenance.set_write_freeze(true)$$, 'complete guards activate again');
SELECT lives_ok($$SELECT waffles_maintenance.set_write_freeze(false)$$, 'freeze remains reversible');

SELECT * FROM finish();
ROLLBACK;
