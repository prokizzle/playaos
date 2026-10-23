# Admin Teams Design

## Goal

Replace the free-text `admin_title` field on admin profiles with a structured relationship to named admin teams. Each team represents a camp area of responsibility, owned by one council member (admin). The camp directory "Camp Leadership" section becomes "Waffle Council" and groups admins by team.

## Architecture

One-to-many: a team has many admins, an admin belongs to one team (per year). Teams are year-scoped for historical tracking. A team has a single designated lead (the council member responsible for that area).

## Schema Changes

**Modify `admin_teams`** — add lead:
```sql
ALTER TABLE admin_teams ADD COLUMN lead_user_id UUID REFERENCES profiles(id) ON DELETE SET NULL;
```

**Modify `profiles`** — add team FK, drop title:
```sql
ALTER TABLE profiles ADD COLUMN admin_team_id UUID REFERENCES admin_teams(id) ON DELETE SET NULL;
ALTER TABLE profiles DROP COLUMN admin_title;
```

**Drop `admin_team_members`** — unused many-to-many join table replaced by direct FK.

Resulting tables:
- `admin_teams(id, name, year, description, lead_user_id → profiles, created_at)`
- `profiles.admin_team_id → admin_teams` (nullable)

Both FKs are nullable — no circular insert problem. Cascade behavior: deleting a team NULLs assigned admins' `admin_team_id`; deleting an admin NULLs the team's `lead_user_id`.

## UI Surfaces

### 1. Settings → Teams (`/admin/settings/teams`)

Rebuild the existing (unused) `teams/page.tsx`. Defaults to current year with a year switcher for historical viewing.

- **Team list:** table showing team name, lead (avatar + name), member count, edit/delete actions.
- **Create/Edit modal:** name, description, lead (dropdown of admins for that year).
- **Team detail / assign admins:** panel listing admins on this team. Add dropdown shows admins not yet assigned (with a warning if reassigning from another team — "This will move them from Team X"). Remove sets `admin_team_id` to null.

Setting the lead from this page also assigns that admin to the team (sets their `admin_team_id`).

### 2. Admin Profile — Team Dropdown

Replace the `admin_title` free-text input with a `<select>` showing teams for the current year. Saving updates `profiles.admin_team_id`. This is the profile-side of bidirectional management — both directions write the same FK column.

### 3. Camp Directory — "Waffle Council" Section

Rename "Camp Leadership" to **"Waffle Council"**. Group admins by team:
- One card/section per team: team name as header, description subtitle.
- Lead shown first with a "Lead" badge.
- Other team members listed below.
- Admins with no team assigned shown in an "Unassigned" group at the bottom.

## Data Flow

- All team mutations go through `admin/settings/teams/actions.ts` server actions: `createTeam`, `updateTeam`, `deleteTeam`, `assignLead`, `assignAdminToTeam`, `removeAdminFromTeam`.
- Profile team assignment uses the existing profile update action (sets `admin_team_id`).
- Cache: `invalidate.adminProfiles()` + directory cache on any team or assignment mutation.
- Year scoping: profile dropdown only shows teams for `new Date().getFullYear()`. Settings page has a year switcher.

## Out of Scope

- Non-admin member → team membership (existing "special interests" concept — separate feature).
- Automated year rollover / team copying between years.
