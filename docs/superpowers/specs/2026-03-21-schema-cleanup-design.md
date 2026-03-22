# Schema Cleanup & Platform Generalization Design

**Date:** 2026-03-21
**Status:** Approved

## Purpose

Reduce PlayaOS from 103 tables to ~75 by removing dead code, gold plating from the original single-camp fork, and consolidating duplicate structures. Zero feature loss for camp operations. Pre-launch cleanup before onboarding customers.

## Context

PlayaOS was forked from a single camp's admin app (waffles-admin). That camp had specific features (Camp Olympics, Summer Camp weekends at an Airbnb, rideshare matching, caravan management) that were ported as-is. As a multi-tenant platform, these should be either generalized or removed.

Validated against Opulent Temple's 250-person camp operations: every feature OT needs (tiered dues, hosting shifts, build/strike, meal plans, power grid, RV management, early arrival) already exists in PlayaOS's core tables.

## Phase 1: Drop Dead Tables (7 tables)

Zero references in codebase. Safe to delete via migration.

| Table | Notes |
|-------|-------|
| `user_profiles` | Legacy, replaced by `profiles` |
| `members_backup` | One-time backup artifact |
| `camp_history` | Never used |
| `segment_templates` | Email campaign feature never built |
| `email_filter_presets` | Email campaign feature never built |
| `campaigns` | Email campaign system never built |
| `campaign_email_logs` | Email campaign system never built |

**Migration:** `DROP TABLE IF EXISTS ... CASCADE` for each. Remove Drizzle schema exports and relations. Remove any lingering imports.

## Phase 2: Drop Gold-Plated Feature Tables (17 tables)

### Camp Games → DELETE (5 tables)

`camp_games_events`, `camp_games_medals`, `camp_games_roles`, `camp_games_teams`, `camp_games_team_members`

One camp's Olympics/competition tradition. Not a platform feature. Daily schedule items (yoga, workshops, sound baths) are handled by existing `meetings` table.

### Summer Camp → DELETE (4 tables)

`summer_camp_events`, `summer_camp_rsvps`, `summer_camp_tasks`, `summer_camp_task_signups`

Modeled as a multi-day event with RSVPs, lodging costs, and dietary tracking. In reality, precompression for most camps is simpler: a date range with a task list. Replace with:

- **Date range:** Add entry to `important_dates` with category `"precomp"`
- **Tasks:** Use existing `tasks` table with `phase: 'precomp'`
- **Attendance:** Add `precomp_attending` boolean and `precomp_dates` jsonb to `member_camp_years`

### Rideshare → DELETE (3 tables)

`rideshare_offers`, `rideshare_passengers`, `rideshare_requests`

Nice-to-have, not core camp operations. Camps can use external tools (Google Sheets, dedicated rideshare apps).

### Caravans → DELETE (2 tables)

`caravans`, `caravan_vehicles`

Niche logistics feature. Very few camps organize formal caravans.

### Chat Groups → DELETE (3 tables)

`chat_groups`, `chat_group_invitations`, `chat_group_access_logs`

Most camps use Slack, Discord, or WhatsApp. Replace with:

- Add `group_chat_url` text field to `camp_settings`
- Add `group_chat_instructions` text field to `camp_settings`
- Onboarding checklist item links to the chat

## Phase 3: Consolidate Duplicate Structures (save 4 tables)

Packing list and checklist have identical parallel structures. Merge into one generic checklist system.

### Current (8 tables)

| Packing List | Checklist |
|-------------|-----------|
| `packing_list_categories` | `checklist_categories` |
| `packing_list_items` | `checklist_items` |
| `member_packing_items` | `member_checklist_progress` |
| `member_custom_packing_items` | `member_custom_checklist_items` |

### Consolidated (4 tables)

Add a `checklist_type` enum (`'packing' | 'onboarding' | 'precomp' | 'arrival'`) to the checklist tables:

- `checklist_categories` — add `checklist_type` column
- `checklist_items` — add `checklist_type` column
- `member_checklist_progress` — absorbs `member_packing_items`
- `member_custom_checklist_items` — absorbs `member_custom_packing_items`

**Data migration:** Copy all `packing_list_*` rows into `checklist_*` tables with `checklist_type = 'packing'`, then drop the packing tables.

## Phase 4: Schema Additions (0 new tables, field additions only)

### member_camp_years — new fields

```sql
ALTER TABLE member_camp_years
  ADD COLUMN precomp_attending boolean DEFAULT false,
  ADD COLUMN precomp_dates jsonb DEFAULT '[]',
  ADD COLUMN deposit_amount numeric(10, 2),
  ADD COLUMN deposit_status text DEFAULT 'none'
    CHECK (deposit_status IN ('none', 'held', 'returned', 'forfeited'));
```

### camp_settings — new fields

```sql
ALTER TABLE camp_settings
  ADD COLUMN group_chat_url text,
  ADD COLUMN group_chat_instructions text;
```

### important_dates — new category

Add `'precomp'` to the `date_category` enum (or add as a new importantDates entry type).

### tasks — new phase

Add `'precomp'` to the task `phase` enum if not already present.

## Phase 5: Code Cleanup

For each dropped table:
1. Remove from `schema.ts` (table + relations)
2. Remove from `relations.ts`
3. Remove all imports across `src/` and `services/`
4. Remove associated server actions, pages, components, tests
5. Remove associated contracts from `src/lib/contracts/`
6. Remove associated nav items from `admin-nav.tsx`
7. Remove associated feature gates from `src/lib/casl/abilities.ts`
8. Remove associated cache invalidation entries
9. Remove associated DB views that reference dropped tables

## Phase 6: View Audit — COMPLETED

Audited all 35 DB views. Only **1 view** references tables being dropped:

| View | Depends On | Action |
|------|-----------|--------|
| `will_call_rides` | `rideshare_offers` | **DROP** (rideshare being removed) |

All other views (container_manifest, camp_games, summer_camp references) — **no dependencies found**. Safe to proceed with table drops.

## Summary

| Metric | Before | After |
|--------|--------|-------|
| Tables | 103 | ~75 |
| Removed (dead) | — | 7 |
| Removed (gold plating) | — | 17 |
| Consolidated | 8 | 4 |
| New tables | — | 0 |
| New columns | — | 6 |

## Risks

- **Data loss:** No customers, no production data. Migrations are safe.
- **View dependencies:** Must audit views before dropping tables.
- **Contract cleanup:** Summer camp and rideshare contracts need removal.
- **Test cleanup:** Tests referencing dropped tables need removal.

## Execution Order

1. Phase 6 first (audit views, identify dependencies)
2. Phase 1 (dead tables — easiest, no code references)
3. Phase 2 (gold plating — requires code cleanup per feature)
4. Phase 3 (consolidation — data migration + code refactor)
5. Phase 4 (field additions — after consolidation)
6. Phase 5 (code cleanup — continuous throughout)
