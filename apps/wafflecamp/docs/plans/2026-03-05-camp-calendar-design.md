# Camp Calendar Configuration

**Date:** 2026-03-05
**Status:** Approved

## Problem

The `/admin/calendar` page currently uses a `?cal=` query param to select a Google Calendar — transient, per-session, and defaults to the admin's personal primary calendar. Camp events, personal events, and interviews all mix together. There is no way to designate a shared camp calendar for the whole organisation.

## Goal

Allow a super-admin to designate one Google Calendar as the official camp calendar. All admins then see only that calendar on the calendar page, with no selector. The configuration lives in Settings → Integrations.

## Design

### Database

Migration `00190_add_app_config.sql` creates an `app_config` singleton table:

```sql
CREATE TABLE app_config (
  id TEXT PRIMARY KEY DEFAULT 'default',
  camp_google_calendar_id TEXT,
  camp_google_calendar_name TEXT,
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

ALTER TABLE app_config ADD CONSTRAINT app_config_singleton CHECK (id = 'default');
INSERT INTO app_config (id) VALUES ('default');
```

RLS:
- `SELECT`: authenticated users (calendar page reads it server-side)
- `UPDATE`: super-admins only

`camp_google_calendar_name` is cached at save time so the calendar page can display the name without an extra Google API call.

### Google API

Add `createCalendar(accessToken: string, name: string): Promise<{ id: string; summary: string }>` to `src/lib/google/calendar.ts`. Calls `POST /calendar/v3/calendars`.

### Server Actions

New file: `src/app/(portal)/admin/settings/integrations/camp-calendar-actions.ts`

- `getCampCalendarConfig()` — reads `app_config`, returns `{ id, name } | null`
- `saveCampCalendar(calendarId, calendarName)` — upserts `app_config`, requires super-admin
- `createAndSaveCampCalendar()` — creates a new `"Waffles & House"` Google Calendar via the API, then calls `saveCampCalendar()`

### UI: Settings → Integrations

A "Camp Calendar" panel is added below the existing Google connection panel. It is only shown when Google is connected. Edit controls are only active for super-admins.

**Not configured state:**
- Heading + explanatory subtext
- Dropdown of the admin's writable Google Calendars with a "Save" button
- Divider + "Create new 'Waffles & House' calendar" button (one action: create + save)

**Configured state:**
- Calendar name shown (linked to Google Calendar)
- "Change" button reveals the selector inline to reconfigure

### UI: `/admin/calendar` Page

- Reads `app_config.camp_google_calendar_id` server-side
- **If configured:** removes the `?cal=` selector entirely; shows the calendar name in the heading; passes the locked `calendarId` to the event list, create form, and sync panel
- **If not configured:** replaces the empty state with a "No camp calendar configured" card linking to Settings → Integrations

No changes needed to `CalendarEventList`, `CreateEventForm`, or `SyncPanel` — they already accept `calendarId` as a prop.

## Out of Scope

- Per-admin calendar overrides
- Multiple camp calendars
- Syncing the camp calendar to member devices
