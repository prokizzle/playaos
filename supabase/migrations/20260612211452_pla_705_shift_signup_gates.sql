-- PLA-705: shift signup behavioral gates.
-- 4 gates: capacity enforcement (honor maxSlots), one-per-shift (UNIQUE),
-- waitlist with auto-promotion, time-bound signup windows.
-- Note: ADD CONSTRAINT IF NOT EXISTS is not valid PostgreSQL syntax; use a
-- DO block to check constraint existence before adding.

SET lock_timeout = '2s';
SET statement_timeout = '20s';

-- Gate 2: one signup per shift per user.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.table_constraints
    WHERE constraint_schema = 'public'
      AND table_name = 'shift_signups'
      AND constraint_name = 'shift_signups_shift_user_unique'
  ) THEN
    ALTER TABLE public.shift_signups
      ADD CONSTRAINT shift_signups_shift_user_unique UNIQUE (shift_id, user_id);
  END IF;
END;
$$;

-- Gate 3: waitlist support — distinguishes waitlisted from active signups.
ALTER TABLE public.shift_signups
  ADD COLUMN IF NOT EXISTS waitlisted_at timestamptz;

-- Gate 4: time-bound enforcement — distinguishes canceled from never-signed-up.
ALTER TABLE public.shift_signups
  ADD COLUMN IF NOT EXISTS canceled_at timestamptz;
