# Shift Signup + Cancel — Design

**Date:** 2026-06-06
**Issue:** PLA-705 (② in BRC delivery pipeline)
**Research:** Current schema structurally capable but behaviorally empty — all 4 gates below are net-new.

## Goal

Member-self shift signup + cancel with 4 behavioral gates: capacity enforcement, one-signup-per-shift, overlap detection, published-only gate, waitlist with auto-promotion, and time-bound signup windows. Feels like a real shift-scheduling system.

## Current state (what exists)

- `shifts`: id, shiftDate, startTime, endTime, maxSlots (default 6), isPublished, year, shiftTypeId, orgId
- `shiftSignups`: id, shiftId, userId, status ("signed_up" default), role ("volunteer"), orgId, createdAt
- `shiftTypes`: id, name, description
- v1 shifts API: read-only `GET /shifts` with year/date/published filters
- api-client: `shifts.list(params?)` only

## Schema changes (migration)

```sql
-- 1. One signup per shift per user (gate 2)
ALTER TABLE public.shift_signups ADD CONSTRAINT shift_signups_shift_user_unique UNIQUE (shift_id, user_id);

-- 2. Add waitlist support (gate 3)
ALTER TABLE public.shift_signups ADD COLUMN waitlisted_at timestamptz;

-- 3. Add canceled_at for time-bound enforcement (gate 4)
ALTER TABLE public.shift_signups ADD COLUMN canceled_at timestamptz;
```

No new tables. `waitlisted_at` distinguishes waitlisted signups from active ones. `canceled_at` distinguishes canceled from never-signed-up.

Drizzle schema updated via `pnpm db:pull` + post-pull fixes.

## Behavioral gates

### Gate 1 — Capacity enforcement
- Count active signups (status = "signed_up") for the shift where `waitlisted_at IS NULL`.
- If `count >= shift.maxSlots`, the signup goes to waitlist (see Gate 3).
- Admin override: admin signup ignores capacity.

### Gate 2 — One signup per shift (DB unique)
- `UNIQUE(shift_id, user_id)` enforced at the DB level.
- `INSERT … ON CONFLICT (shift_id, user_id) DO NOTHING` → zero rows = already signed up → returns "already_signed_up".

### Gate 3 — Waitlist with auto-promotion
- When a signup is rejected by capacity (Gate 1), the user can join the waitlist instead of a hard reject.
- Waitlisted signups: `status = "signed_up"` AND `waitlisted_at IS NOT NULL`.
- On cancel: `DELETE shift_signups WHERE id = $canceledId`. Then find the earliest waitlisted signup for the same shift (`waitlisted_at ASC LIMIT 1`) and clear its `waitlisted_at` (promote to active). Returns `{ canceled, promoted: signupId | null }`.
- Waitlisted signups also count against the unique constraint — you can't waitlist yourself twice.

### Gate 4 — Time-bound signup windows
- Can't sign up for a shift whose `startTime` has already passed (rejects: `now > startTime` on shift date).
- Can't cancel a signup if the shift has already started (rejects: `now >= shift.startTime` on the shift date).
- Published-only: shift must have `isPublished = true`.

## Core (`packages/portal-data/src/shifts/signup.ts`)

`db`-injected, `Result`-returning (ADR-032).

```ts
type SignupResult<T> = { ok: true; value: T } | { ok: false; code: SignupErrorCode; error: string };

signUpForShift({ db, orgId, shiftId, userId, role? })
  → { ok: true, value: { signupId, waitlisted: boolean } }
  → { ok: false, code: "shift_not_found" | "not_published" | "already_started" | "already_signed_up" | "at_capacity_waitlisted" | "internal" }

cancelShiftSignup({ db, orgId, signupId, userId })
  → { ok: true, value: { canceled: true, promotedSignupId: string | null } }
  → { ok: false, code: "signup_not_found" | "not_your_signup" | "shift_already_started" | "internal" }
```

**Signup flow:**
1. Load shift (org-scoped) → not_found / not_published / already_started
2. Count active signups (where waitlisted_at IS NULL)
3. If at capacity → insert with `waitlisted_at: now()` → return `{ waitlisted: true }`
4. If under capacity → insert on conflict `(shiftId, userId)` → if zero rows: already_signed_up
5. Return `{ signupId, waitlisted: false }`

**Cancel flow:**
1. Load signup (org-scoped, userId) → not_found / not_your_signup
2. Load shift → already_started check
3. DELETE the signup row
4. Find earliest waitlisted for same shift, promote → `{ promotedSignupId }`

## Routes

### v1 API (API-key auth, `requireApiScope(c, "shifts:write")`)
- `POST /shifts/:shiftId/signup` → body `{ userId }` → admin signup (no capacity check)
- `DELETE /shifts/signups/:signupId` → admin cancel

### Embed API (member Bearer, `authenticateEmbedRequest`)
- `POST /api/embed/v1/shifts/signup` → body `{ shiftId }` → `{ signupId, waitlisted: boolean }`
- `DELETE /api/embed/v1/shifts/signups/:signupId` → `{ canceled: true, promotedSignupId: string | null }`

Identity: `userId = auth.profileId` (member cannot sign up another member or admin-override).

## api-client

- `members.self.shifts.signup(shiftId, { accessToken })` → `ShiftSignupResult`
- `members.self.shifts.cancel(signupId, { accessToken })` → `{ canceled, promotedSignupId }`
- `admin.shifts.signup(payload, { accessToken })` — admin override, no capacity check
- `admin.shifts.cancel(signupId, { accessToken })` — admin cancel without userID gate

## Testing

**Core:**
- signup: under capacity → ok; at capacity → waitlisted; already signed up → conflict; not published → reject; past shift → reject
- cancel: ok; destroys signup + promotes waitlisted; cancel your own only (wrong userId → not_your_signup); past shift → reject

**Routes:**
- embed signup/cancel with member Bearer; identity from auth (can't sign up as someone else)
- v1 admin signup/cancel with API key

## Rollout

1. Migration + Drizzle schema update
2. Core (`portal-data/src/shifts/signup.ts`)
3. Embed + v1 routes
4. api-client methods
5. BRC consumes for `/member/shifts` page
