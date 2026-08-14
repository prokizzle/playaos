# 078 — Drop profiles.admin_title in favor of admin_teams

**Status:** Accepted
**Date:** 2026-08-14
**Linear:** [PLA-88](https://linear.app/feelingmindful/issue/PLA-88), [PLA-1127](https://linear.app/feelingmindful/issue/PLA-1127)

## Context

`profiles.admin_title` was a free-text field ("Camp Lead", "Kitchen", "Music")
self-edited by each admin on their own profile, displayed under their name in
the member directory and gated as a required "complete your admin setup" item.

PLA-88 shipped a structured replacement — `admin_teams` (org + year scoped) and
`admin_team_members` (profile ↔ team, with a `lead`/`member` role) — with a
full CRUD UI at `/admin/settings/teams`. That work landed without a
corresponding cleanup pass: `admin_title` kept shipping in parallel, so every
admin's leadership info could live in either place, or both, with no
reconciliation between them.

## Decision

1. Drop `profiles.admin_title` and remove every reader/writer of it. The
   directory, gates, and API surfaces that displayed `adminTitle` now compute
   it as a comma-joined label from the admin's current-year `admin_team_members`
   rows, keeping the same field name (`adminTitle: string | null`) and shape
   at every consumer — including `packages/embed-sdk` and
   `services/api/src/routes/embed/directory.ts` — so no public contract
   changes.
2. Remove the self-edit "Title / Position" field from the member's own profile
   form entirely. Team assignment becomes admin-only, done via
   `/admin/settings/teams` (any admin/super_admin can assign teams, including
   themselves — this is not a net loss of self-service, just moved to the
   admin surface that already owns team data).
3. The "admin setup" gate's "admin title set" requirement becomes "assigned to
   an admin team for the active year", with its action link repointed from
   `/member/profile` to `/admin/settings/teams`.
4. `apps/portal/src/app/admin/members/actions.ts`'s `updateProfileFull` and
   its audited-fields list drop `admin_title` outright — no UI in
   `admin/members` ever exposed it as an editable field, so this was dead
   plumbing inherited from the shared `ProfileFormData` type.

## Consequences

### Good

- One source of truth for "what team is this admin on" — no more admin_title
  vs. admin_team_members drift.
- Zero breaking change to `packages/embed-sdk` or the embed REST route: the
  `adminTitle` field name and `string | null` shape are preserved end-to-end,
  only the data source moves from a column read to a computed join.
- Team assignment is year-scoped by design (matches how camp leadership
  actually rotates year to year), which free text never captured.

### Bad

- Admins can no longer set their own title inline on their profile page —
  they (or another admin) must use `/admin/settings/teams` instead. Judged
  acceptable: that page is admin-accessible already, and the alternative
  (keeping a second free-text field) reintroduces the exact duplication this
  ADR removes.
- The `member_current_year` view (unused in application code today, confirmed
  via repo-wide grep) had to be dropped and recreated without the column,
  since Postgres refuses `DROP COLUMN` on a column a view selects.

## What we considered and rejected

- **Keep a decoupled free-text field for self-description, on top of
  admin_teams** — avoids the self-edit UX change, but keeps exactly the two
  parallel "who's on what team" concepts this ADR exists to collapse into one.
- **Rename the `adminTitle` field across the stack to something like
  `adminTeamLabel`** — more honest naming, but turns an internal-only change
  into a breaking rename for `packages/embed-sdk` consumers and the embed
  REST contract for zero functional benefit.
