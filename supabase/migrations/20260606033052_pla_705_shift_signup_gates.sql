-- PLA-705: shift signup behavioral gates.
-- 4 gates: capacity enforcement (honor maxSlots), one-per-shift (UNIQUE),
-- waitlist with auto-promotion, time-bound signup windows.

-- Gate 2: one signup per shift per user.
ALTER TABLE public.shift_signups
  ADD CONSTRAINT IF NOT EXISTS shift_signups_shift_user_unique UNIQUE (shift_id, user_id);

-- Gate 3: waitlist support — distinguishes waitlisted from active signups.
ALTER TABLE public.shift_signups
  ADD COLUMN IF NOT EXISTS waitlisted_at timestamptz;

-- Gate 4: time-bound enforcement — distinguishes canceled from never-signed-up.
ALTER TABLE public.shift_signups
  ADD COLUMN IF NOT EXISTS canceled_at timestamptz;
