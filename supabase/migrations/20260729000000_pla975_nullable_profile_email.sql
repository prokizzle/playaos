-- PLA-975 / ADR-060: allow a profile to exist with no email address.
--
-- Many camp members never have an account — a partner, a child, an RV-mate whose
-- group leader handles everything — but the camp still counts them for meals,
-- shelter, vehicle passes and headcounts. `supabase_user_id` is already nullable
-- with a PARTIAL unique index, so account-less profiles are already a first-class
-- state; the NOT NULL on `email` was the only thing preventing a person with no
-- address from being represented at all.
--
-- NULL means "no address on file" — not "unknown", not "pending". Such a profile is
-- a full roster member; it simply cannot be emailed or invited until an address is
-- added.
--
-- Metadata-only: dropping NOT NULL takes no table rewrite. Guards kept per the repo
-- convention (Squawk require-timeout-settings).
set lock_timeout = '2s';
set statement_timeout = '20s';

-- Squawk is right that this can break clients assuming non-null, which is exactly why
-- ADR-060 treats it as a one-way widening change rather than a routine alter. The break
-- was handled rather than ignored: flipping the Drizzle column surfaced 48 typecheck
-- sites across 8 packages, all resolved on their merits, plus 35 JSX render sites the
-- compiler cannot see (null is a legal ReactNode) and a documented /api/v1 contract
-- change. Reverting would require backfilling every null first.
-- squawk-ignore ban-drop-not-null
ALTER TABLE public.profiles ALTER COLUMN email DROP NOT NULL;

COMMENT ON COLUMN public.profiles.email IS
  'Email address, or NULL for a roster member with no address on file (ADR-060). Never unique.';

-- The merge audit log records the address of the account that was merged away. With
-- addresses now optional, "there wasn't one" is a truthful value — the alternative is
-- an empty string, which is indistinguishable from a real blank and would make the log
-- lie about what was merged.
-- Same widening, forced by the one above: the log records the merged-away account's
-- address, which may now legitimately not exist. The only consumer is the merge wizard,
-- updated in this PR.
-- squawk-ignore ban-drop-not-null
ALTER TABLE public.account_merge_logs ALTER COLUMN merged_profile_email DROP NOT NULL;

COMMENT ON COLUMN public.account_merge_logs.merged_profile_email IS
  'Email of the merged-away account, or NULL if it had none on file (ADR-060).';
