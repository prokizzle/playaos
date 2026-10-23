# ADR: PostgREST embed for directory and admin `member_camp_years`

## Context

Filtering “attending this year” used two round trips: load many `user_id` values, then `profiles.in("id", large[])`, which can hit PostgREST URL length limits. The app uses the Supabase JS client (PostgREST) only; Drizzle was removed.

## Decision

- Use an embedded `member_camp_years` relation on `profiles.select(...)`.
- For “attending only” filters, use `member_camp_years!inner(...)` and `.eq` on `member_camp_years.year` and `member_camp_years.attendance_response` so the filter is applied in the database, not via a large `in` list.
- `GET /api/member/directory` with `filter=attending`: the inner join returns only the matching `member_camp_years` row(s) in the embed, so a **second** query fetches full year history for the current page: `.in("user_id", pageIds)` (bounded by pagination). If that query errors, the handler returns 500; callers do not get a partial `yearsAttended` list in that case.
- Admin `GET /api/admin/members?attending=true` follows the same inner-embed pattern. `?attending=false` still uses a precomputed list of attending user ids for exclusion when needed.

## Alternatives considered

- **Postgres RPC**: more moving parts; deferred unless embed limits appear.
- **Drizzle**: not present in the codebase for these routes.

## Consequences

- Slightly more complex tests (assert select strings and join filters for `attending=true`).
- `yearsAttended` in the member directory response lists years where `attendance_response === "attending"` (documented in `docs/api/README.md`).
