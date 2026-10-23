# Cron Reminders: Per-Type Toggle Design

**Date:** 2026-06-02
**Status:** Approved
**Scope:** Database migration, settings UI, cron route refactor, 2 new reminder functions

## Problem

The current system has one master toggle (`cron_reminders_enabled` in `camp_settings`) controlling 4 reminder types (payment, shift, document, onboarding) from a single 9 AM cron. Admins cannot disable individual types — they're all-or-nothing.

## Solution

Replace the single toggle with per-type toggles stored in a dedicated `reminder_settings` table. Drop shift reminders entirely. Add 3 new reminder types. Move the cron to Thursdays at 9 AM.

## Reminder Types

| Type                | Target                                                                 | Notes                   |
| ------------------- | ---------------------------------------------------------------------- | ----------------------- |
| `payment`             | `user_payment_status` unpaid, `attendance_response = 'attending'`        | Still gated on Sunday   |
| `onboarding`          | Readiness < 100%, attending                                            | Existing logic          |
| `documents`           | Unsigned active docs with deadlines                                    | Existing logic          |
| `logistics_undecided` | Attending, NULL on transport/arrival/bike/etc.                         | **New**                   |
| `photo_avatar`        | Attending, `profile_photo_path IS NULL`, onboarding done                 | **New**                   |
| `photo_fullsize`      | Has avatar, `profile_photo_original_path IS NULL`, attending             | **New**                   |
| `attendance_nudge`    | `member_camp_years.attendance_response = 'undecided'`                    | **New**                   |

## Database

### Migration

```sql
CREATE TABLE public.reminder_settings (
  type         TEXT PRIMARY KEY,  -- slug matching the 6 types above
  enabled      BOOLEAN NOT NULL DEFAULT false,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Seed all 6 types as disabled (opt-in from zero)
INSERT INTO public.reminder_settings (type) VALUES
  ('payment'), ('onboarding'), ('documents'),
  ('logistics_undecided'), ('photo_avatar'), ('photo_fullsize'), ('attendance_nudge');
```

### Cleanup

Drop `camp_settings` row with key `cron_reminders_enabled` (migration or manual).

Remove the `getCronRemindersEnabled` / `setCronRemindersEnabled` functions and the old `cron-reminders.ts` settings module.

## Cron Changes

### Schedule

`vercel.json`: change `/api/cron/reminders` schedule from `0 9 * * *` to `0 9 * * 4` (Thu 9 AM).

### Route logic

```typescript
// GET /api/cron/reminders
// 1. Auth guard (existing)
// 2. Load reminder_settings WHERE enabled = true
// 3. For each enabled type, run the corresponding function
// 4. Payment reminder keeps internal `isSunday` gate as second check
```

Remove `getCronRemindersEnabled()` call — the per-type `enabled` column replaces it.

Remove `sendShiftReminders()` entirely.

### New functions

`sendLogisticsUndecidedReminders()` — query `member_camp_years` + `profiles` for attending members with NULL on transport, arrival, bike, cook/clean, departure.

`sendPhotoAvatarReminders()` — query `profiles` for `profile_photo_path IS NULL`, onboarding done, attending.

`sendPhotoFullsizeReminders()` — query `profiles` for `profile_photo_path IS NOT NULL AND profile_photo_original_path IS NULL`, attending.

`sendAttendanceNudgeReminders()` — query `member_camp_years` for `attendance_response = 'undecided'`, current year.

All follow existing patterns: query → sendEmail + sendPush → log results.

## UI

### Page: `/admin/settings/cron`

Replace single checkbox with list of 6 toggle cards:

```
+------------------------------------------+
| Payment Reminder              [enabled]  |
| Marked attending, haven't paid dues      |
+------------------------------------------+
| Onboarding Reminder           [enabled]  |
| Attending, readiness < 100%              |
+------------------------------------------+
...
```

Server action: `updateReminderSetting(type: string, enabled: boolean)`. Requires super admin.

Remove the old `actions.ts` that toggled `cron_reminders_enabled`.

### Server action

```typescript
export async function updateReminderSetting(type: string, enabled: boolean): Promise<Result<void>> {
  // requireAuth → verify admin role
  // UPSERT reminder_settings SET enabled, updated_at
  // invalidate.adminSettings()
}
```

## Decision Log

| Decision                                                | Alternatives                      | Reason                                                                                 |
| ------------------------------------------------------- | --------------------------------- | -------------------------------------------------------------------------------------- |
| `reminder_settings` table instead of `camp_settings` kv    | kv pairs                           | Cleaner schema, easier bulk reads, extensible                                          |
| 6 toggles, default `enabled = false`                      | Default true                      | Opt-in from zero prevents accidental sends                                             |
| Drop per-type cadence; all fire Thursdays at 9 AM       | Per-type crons                    | Simpler; weekly covers all cases; Sunday payment gate remains internal                 |
| Payment reminder still gated on Sunday                  | Thursday-only for payment too     | Existing UX — members expect Sunday nudge                                              |
| Remove shift reminders entirely                         | Keep as toggle                    | Shifts are push-notified on assignment; reminders redundant                            |

## Non-Goals

- Changing cron frequency beyond Thursday switch
- Per-recipient reminder preferences (member-level push prefs exist but remain unchecked by cron)
- Important date notifications (separate future work)
- Adding individual cadence (`cadence_days`, `last_sent_at`) — not needed at current scale
