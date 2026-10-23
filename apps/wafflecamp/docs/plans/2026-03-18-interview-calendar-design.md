# Interview Calendar Integration

**Date:** 2026-03-18
**Status:** Approved

## Goal

Let admins (especially those using manual scheduling, not Google Calendar integration) add interview events to their calendar and subscribe to a live feed of upcoming interviews.

## Features

### 1. Single-event "Add to Calendar" on admin application page

Under the interview banner on `/admin/applications/[id]`, add two buttons:

- **"Add to Google Calendar"** — link to `calendar.google.com/calendar/r/eventedit` with pre-filled:
  - Title: "Interview: [Applicant Name]"
  - Start/end times (UTC, Google handles timezone conversion)
  - Description: link back to the application page
- **"Download .ics"** — API route `GET /api/admin/interviews/[bookingId]/ical` returns a single VEVENT .ics file

### 2. Webcal subscription feeds

Two iCal feed endpoints (content-type `text/calendar`):

- **Per-interviewer:** `GET /api/admin/interviews/feed/[interviewerId].ics?token=TOKEN`
  - Returns confirmed interviews assigned to that interviewer
- **All interviews:** `GET /api/admin/interviews/feed/all.ics?token=TOKEN`
  - Returns all confirmed interviews across all interviewers

Each VEVENT includes:
- Summary: "Interview: [Applicant Name]"
- Start/end time (UTC)
- Description: interviewer name, applicant email, candidate timezone, link to application
- UID: booking ID (for calendar app deduplication)

### 3. Feed authentication

Calendar apps can't use cookie auth. Token-based approach:

- Add `calendar_feed_token` column to `profiles` table (nullable, UUID)
- Token generated on first request from admin settings
- Feed URLs include `?token=TOKEN`
- Admin can regenerate token (invalidates old subscriptions)
- Token validated in feed routes — reject with 401 if invalid

### 4. UI for feed subscription

On the admin scheduling settings page (`/admin/settings/scheduling`):

- "Interview Calendar Feeds" section
- "Your Interviews" — copyable `webcal://` URL for the admin's interviewer feed
- "All Interviews" — copyable `webcal://` URL for the all-interviews feed
- "Regenerate Token" button with confirmation

## Implementation notes

- Use raw iCal string generation (no library needed for simple VEVENTs)
- Google Calendar link uses URL params: `text`, `dates` (formatted as `YYYYMMDDTHHmmSSZ/YYYYMMDDTHHmmSSZ`), `details`
- Webcal feeds should set `Cache-Control: no-cache` so calendar apps refresh
- Feed returns events from the current year only
- Migration: add `calendar_feed_token uuid` to profiles

## Rejected alternatives

- **Shared secret in URL path** (e.g., `/feed/SECRET/all.ics`) — less standard than query param, harder to regenerate
- **OAuth for calendar apps** — overkill, no calendar app supports this for feed subscriptions
- **Third-party calendar service** — unnecessary dependency for simple iCal generation
