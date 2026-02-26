# Interview Scheduling System Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Build a self-hosted Cal.com replacement for interview scheduling with Google Calendar integration, public booking page, and admin availability management.

**Architecture:** Public API routes serve available slots computed from interviewer availability minus Google Calendar busy times. Bookings create events on interviewer calendars and send confirmation emails. Admin UI manages interviewer availability patterns and booking overrides.

**Tech Stack:** Next.js 16 (App Router), Supabase (PostgreSQL), Google Calendar API v3, Resend (email), date-fns (time handling), react-day-picker (calendar UI)

---

## Phase 1: Database Schema (Migration 00056)

### Task 1.1: Create Interviewers Table

**Files:**
- Create: `supabase/migrations/00056_add_interview_scheduling.sql`

**Step 1: Write the migration SQL**

```sql
-- Migration: Add Interview Scheduling System
-- Creates tables for interviewers, availability, and bookings

-- ============================================
-- INTERVIEWERS TABLE
-- Tracks which admins can conduct interviews and their Google Calendar connection
-- ============================================
CREATE TABLE IF NOT EXISTS interviewers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,

  -- Google OAuth credentials (encrypted in production)
  google_access_token TEXT,
  google_refresh_token TEXT,
  google_token_expires_at TIMESTAMPTZ,
  google_calendar_id TEXT DEFAULT 'primary',

  -- Status
  is_active BOOLEAN NOT NULL DEFAULT true,

  -- Timestamps
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

  -- Constraints
  CONSTRAINT interviewers_user_id_unique UNIQUE (user_id)
);

-- Index for active interviewers
CREATE INDEX IF NOT EXISTS idx_interviewers_active ON interviewers(is_active) WHERE is_active = true;

-- ============================================
-- INTERVIEWER AVAILABILITY PATTERNS
-- Weekly recurring availability (e.g., "Mondays 10am-12pm")
-- ============================================
CREATE TABLE IF NOT EXISTS interviewer_availability (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  interviewer_id UUID NOT NULL REFERENCES interviewers(id) ON DELETE CASCADE,

  -- Day of week (0 = Sunday, 6 = Saturday)
  day_of_week SMALLINT NOT NULL CHECK (day_of_week >= 0 AND day_of_week <= 6),

  -- Time range (stored in interviewer's timezone, but we normalize to UTC for queries)
  start_time TIME NOT NULL,
  end_time TIME NOT NULL,

  -- Timezone for this availability pattern
  timezone TEXT NOT NULL DEFAULT 'America/Los_Angeles',

  -- Timestamps
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

  -- Constraints
  CONSTRAINT availability_time_order CHECK (start_time < end_time)
);

-- Index for finding availability by interviewer
CREATE INDEX IF NOT EXISTS idx_availability_interviewer ON interviewer_availability(interviewer_id);

-- ============================================
-- AVAILABILITY OVERRIDES
-- Date-specific exceptions (blocks or additional availability)
-- ============================================
CREATE TABLE IF NOT EXISTS availability_overrides (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  interviewer_id UUID NOT NULL REFERENCES interviewers(id) ON DELETE CASCADE,

  -- The specific date this override applies to
  override_date DATE NOT NULL,

  -- Override type: 'block' removes all availability, 'available' adds specific hours
  override_type TEXT NOT NULL CHECK (override_type IN ('block', 'available')),

  -- For 'available' type: specific time range
  start_time TIME,
  end_time TIME,

  -- Reason for the override (optional, for admin notes)
  reason TEXT,

  -- Timestamps
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

  -- Constraints
  CONSTRAINT override_time_order CHECK (
    override_type = 'block' OR (start_time IS NOT NULL AND end_time IS NOT NULL AND start_time < end_time)
  )
);

-- Index for finding overrides by date
CREATE INDEX IF NOT EXISTS idx_overrides_date ON availability_overrides(interviewer_id, override_date);

-- ============================================
-- BOOKING LINKS
-- Configuration for public booking pages
-- ============================================
CREATE TABLE IF NOT EXISTS booking_links (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

  -- URL slug (e.g., "interview" -> /book/interview)
  slug TEXT NOT NULL UNIQUE,

  -- Display info
  title TEXT NOT NULL DEFAULT 'Interview',
  description TEXT,

  -- Booking configuration
  duration_minutes INTEGER NOT NULL DEFAULT 45,
  buffer_before_minutes INTEGER NOT NULL DEFAULT 0,
  buffer_after_minutes INTEGER NOT NULL DEFAULT 15,

  -- Scheduling limits
  min_notice_hours INTEGER NOT NULL DEFAULT 24,
  max_days_ahead INTEGER NOT NULL DEFAULT 30,

  -- Status
  is_active BOOLEAN NOT NULL DEFAULT true,

  -- Timestamps
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Insert default interview booking link
INSERT INTO booking_links (slug, title, description, duration_minutes, buffer_after_minutes)
VALUES ('interview', 'Applicant Interview', 'A 45-minute video call to get to know you and answer your questions about Waffles & House.', 45, 15)
ON CONFLICT (slug) DO NOTHING;

-- ============================================
-- INTERVIEW BOOKINGS
-- Scheduled interview appointments
-- ============================================
CREATE TABLE IF NOT EXISTS interview_bookings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

  -- Link to booking configuration
  booking_link_id UUID NOT NULL REFERENCES booking_links(id) ON DELETE RESTRICT,

  -- Who is being interviewed (links to their application)
  application_id UUID NOT NULL REFERENCES applications(id) ON DELETE CASCADE,

  -- Assigned interviewer
  interviewer_id UUID NOT NULL REFERENCES interviewers(id) ON DELETE RESTRICT,

  -- Candidate info (denormalized for easy access)
  candidate_name TEXT NOT NULL,
  candidate_email TEXT NOT NULL,

  -- Scheduled time (always stored in UTC)
  starts_at TIMESTAMPTZ NOT NULL,
  ends_at TIMESTAMPTZ NOT NULL,

  -- Candidate's timezone at time of booking
  candidate_timezone TEXT NOT NULL,

  -- Google Calendar event ID (for updates/cancellations)
  google_event_id TEXT,

  -- Status
  status TEXT NOT NULL DEFAULT 'confirmed' CHECK (status IN ('confirmed', 'cancelled', 'completed', 'no_show')),
  cancelled_at TIMESTAMPTZ,
  cancelled_by TEXT, -- 'candidate' or 'admin' or user_id
  cancellation_reason TEXT,

  -- Timestamps
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

  -- Constraints
  CONSTRAINT booking_time_order CHECK (starts_at < ends_at)
);

-- Indexes for common queries
CREATE INDEX IF NOT EXISTS idx_bookings_interviewer_time ON interview_bookings(interviewer_id, starts_at) WHERE status = 'confirmed';
CREATE INDEX IF NOT EXISTS idx_bookings_application ON interview_bookings(application_id);
CREATE INDEX IF NOT EXISTS idx_bookings_status ON interview_bookings(status, starts_at);

-- ============================================
-- UPDATED_AT TRIGGERS
-- ============================================
CREATE OR REPLACE FUNCTION update_updated_at_column()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER update_interviewers_updated_at
  BEFORE UPDATE ON interviewers
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

CREATE TRIGGER update_booking_links_updated_at
  BEFORE UPDATE ON booking_links
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

CREATE TRIGGER update_interview_bookings_updated_at
  BEFORE UPDATE ON interview_bookings
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

-- ============================================
-- RLS POLICIES
-- ============================================
ALTER TABLE interviewers ENABLE ROW LEVEL SECURITY;
ALTER TABLE interviewer_availability ENABLE ROW LEVEL SECURITY;
ALTER TABLE availability_overrides ENABLE ROW LEVEL SECURITY;
ALTER TABLE booking_links ENABLE ROW LEVEL SECURITY;
ALTER TABLE interview_bookings ENABLE ROW LEVEL SECURITY;

-- Interviewers: Admins can see all, users can see their own
CREATE POLICY "Admins can manage interviewers"
  ON interviewers FOR ALL
  TO authenticated
  USING (
    EXISTS (SELECT 1 FROM profiles WHERE id = auth.uid() AND role IN ('admin', 'super_admin'))
  );

CREATE POLICY "Users can view their own interviewer record"
  ON interviewers FOR SELECT
  TO authenticated
  USING (user_id = auth.uid());

-- Availability: Admins can manage all, users can manage their own
CREATE POLICY "Admins can manage availability"
  ON interviewer_availability FOR ALL
  TO authenticated
  USING (
    EXISTS (SELECT 1 FROM profiles WHERE id = auth.uid() AND role IN ('admin', 'super_admin'))
  );

CREATE POLICY "Interviewers can manage own availability"
  ON interviewer_availability FOR ALL
  TO authenticated
  USING (
    interviewer_id IN (SELECT id FROM interviewers WHERE user_id = auth.uid())
  );

-- Overrides: Same as availability
CREATE POLICY "Admins can manage overrides"
  ON availability_overrides FOR ALL
  TO authenticated
  USING (
    EXISTS (SELECT 1 FROM profiles WHERE id = auth.uid() AND role IN ('admin', 'super_admin'))
  );

CREATE POLICY "Interviewers can manage own overrides"
  ON availability_overrides FOR ALL
  TO authenticated
  USING (
    interviewer_id IN (SELECT id FROM interviewers WHERE user_id = auth.uid())
  );

-- Booking links: Public read, admin write
CREATE POLICY "Anyone can view active booking links"
  ON booking_links FOR SELECT
  TO anon, authenticated
  USING (is_active = true);

CREATE POLICY "Admins can manage booking links"
  ON booking_links FOR ALL
  TO authenticated
  USING (
    EXISTS (SELECT 1 FROM profiles WHERE id = auth.uid() AND role IN ('admin', 'super_admin'))
  );

-- Bookings: Public can create (for their own application), admins can manage all
CREATE POLICY "Admins can manage all bookings"
  ON interview_bookings FOR ALL
  TO authenticated
  USING (
    EXISTS (SELECT 1 FROM profiles WHERE id = auth.uid() AND role IN ('admin', 'super_admin'))
  );

CREATE POLICY "Users can view their own bookings"
  ON interview_bookings FOR SELECT
  TO authenticated
  USING (
    application_id IN (SELECT id FROM applications WHERE user_id = auth.uid())
  );

-- ============================================
-- COMMENTS
-- ============================================
COMMENT ON TABLE interviewers IS 'Admins who can conduct interviews with Google Calendar integration';
COMMENT ON TABLE interviewer_availability IS 'Weekly recurring availability patterns for interviewers';
COMMENT ON TABLE availability_overrides IS 'Date-specific availability exceptions (blocks or additions)';
COMMENT ON TABLE booking_links IS 'Configuration for public booking pages';
COMMENT ON TABLE interview_bookings IS 'Scheduled interview appointments';
```

**Step 2: Apply the migration**

Run: `supabase db reset` (local) or apply via Supabase dashboard (production)

**Step 3: Regenerate TypeScript types**

Run: `pnpm db:types`

**Step 4: Commit**

```bash
git add supabase/migrations/00056_add_interview_scheduling.sql
git commit -m "feat(db): add interview scheduling schema

Tables: interviewers, interviewer_availability, availability_overrides,
booking_links, interview_bookings

Includes RLS policies and indexes for efficient slot queries.

Co-Authored-By: Claude Opus 4.5 <noreply@anthropic.com>"
```

---

## Phase 2: Google Calendar Integration

### Task 2.1: Google OAuth Configuration

**Files:**
- Create: `src/lib/google/config.ts`

**Step 1: Write the Google OAuth configuration**

```typescript
// Google OAuth configuration for Calendar API

export const GOOGLE_OAUTH_CONFIG = {
  clientId: process.env.GOOGLE_CLIENT_ID!,
  clientSecret: process.env.GOOGLE_CLIENT_SECRET!,
  redirectUri: `${process.env.NEXT_PUBLIC_APP_URL}/api/auth/google/callback`,
  scopes: [
    "https://www.googleapis.com/auth/calendar.readonly",
    "https://www.googleapis.com/auth/calendar.events",
  ],
} as const;

export function getGoogleAuthUrl(state: string): string {
  const params = new URLSearchParams({
    client_id: GOOGLE_OAUTH_CONFIG.clientId,
    redirect_uri: GOOGLE_OAUTH_CONFIG.redirectUri,
    response_type: "code",
    scope: GOOGLE_OAUTH_CONFIG.scopes.join(" "),
    access_type: "offline",
    prompt: "consent",
    state,
  });

  return `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`;
}

export interface GoogleTokens {
  access_token: string;
  refresh_token: string;
  expires_in: number;
  token_type: string;
}

export async function exchangeCodeForTokens(code: string): Promise<GoogleTokens> {
  const response = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      code,
      client_id: GOOGLE_OAUTH_CONFIG.clientId,
      client_secret: GOOGLE_OAUTH_CONFIG.clientSecret,
      redirect_uri: GOOGLE_OAUTH_CONFIG.redirectUri,
      grant_type: "authorization_code",
    }),
  });

  if (!response.ok) {
    const error = await response.text();
    throw new Error(`Token exchange failed: ${error}`);
  }

  return response.json();
}

export async function refreshAccessToken(refreshToken: string): Promise<GoogleTokens> {
  const response = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      refresh_token: refreshToken,
      client_id: GOOGLE_OAUTH_CONFIG.clientId,
      client_secret: GOOGLE_OAUTH_CONFIG.clientSecret,
      grant_type: "refresh_token",
    }),
  });

  if (!response.ok) {
    const error = await response.text();
    throw new Error(`Token refresh failed: ${error}`);
  }

  return response.json();
}
```

**Step 2: Commit**

```bash
git add src/lib/google/config.ts
git commit -m "feat(google): add OAuth configuration for Calendar API

Co-Authored-By: Claude Opus 4.5 <noreply@anthropic.com>"
```

---

### Task 2.2: Google Calendar Client

**Files:**
- Create: `src/lib/google/calendar.ts`

**Step 1: Write the Calendar API client**

```typescript
// Google Calendar API client for interview scheduling

import { addMinutes, parseISO } from "date-fns";

import { refreshAccessToken } from "./config";

interface CalendarEvent {
  id: string;
  summary: string;
  start: { dateTime: string; timeZone?: string };
  end: { dateTime: string; timeZone?: string };
  attendees?: Array<{ email: string; responseStatus?: string }>;
  conferenceData?: {
    createRequest?: { requestId: string };
    entryPoints?: Array<{ entryPointType: string; uri: string }>;
  };
}

interface FreeBusyResponse {
  calendars: {
    [calendarId: string]: {
      busy: Array<{ start: string; end: string }>;
    };
  };
}

export interface BusySlot {
  start: Date;
  end: Date;
}

export interface InterviewerWithTokens {
  id: string;
  google_access_token: string | null;
  google_refresh_token: string | null;
  google_token_expires_at: string | null;
  google_calendar_id: string;
}

/**
 * Ensures we have a valid access token, refreshing if needed
 */
export async function getValidAccessToken(
  interviewer: InterviewerWithTokens,
  updateTokens: (tokens: { access_token: string; expires_at: Date }) => Promise<void>
): Promise<string> {
  if (!interviewer.google_access_token || !interviewer.google_refresh_token) {
    throw new Error("Interviewer has not connected Google Calendar");
  }

  // Check if token is expired (with 5 minute buffer)
  const expiresAt = interviewer.google_token_expires_at
    ? parseISO(interviewer.google_token_expires_at)
    : new Date(0);
  const isExpired = expiresAt < addMinutes(new Date(), 5);

  if (isExpired) {
    const tokens = await refreshAccessToken(interviewer.google_refresh_token);
    const newExpiresAt = addMinutes(new Date(), Math.floor(tokens.expires_in / 60) - 5);

    await updateTokens({
      access_token: tokens.access_token,
      expires_at: newExpiresAt,
    });

    return tokens.access_token;
  }

  return interviewer.google_access_token;
}

/**
 * Query Google Calendar FreeBusy API to get busy times
 */
export async function getFreeBusy(
  accessToken: string,
  calendarId: string,
  timeMin: Date,
  timeMax: Date
): Promise<BusySlot[]> {
  const response = await fetch(
    "https://www.googleapis.com/calendar/v3/freeBusy",
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        timeMin: timeMin.toISOString(),
        timeMax: timeMax.toISOString(),
        items: [{ id: calendarId }],
      }),
    }
  );

  if (!response.ok) {
    const error = await response.text();
    throw new Error(`FreeBusy query failed: ${error}`);
  }

  const data: FreeBusyResponse = await response.json();
  const calendar = data.calendars[calendarId];

  if (!calendar) {
    return [];
  }

  return calendar.busy.map((slot) => ({
    start: parseISO(slot.start),
    end: parseISO(slot.end),
  }));
}

/**
 * Create a calendar event for an interview
 */
export async function createCalendarEvent(
  accessToken: string,
  calendarId: string,
  event: {
    summary: string;
    description: string;
    start: Date;
    end: Date;
    attendeeEmail: string;
    timeZone: string;
  }
): Promise<{ eventId: string; meetLink?: string }> {
  const response = await fetch(
    `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(calendarId)}/events?conferenceDataVersion=1`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        summary: event.summary,
        description: event.description,
        start: {
          dateTime: event.start.toISOString(),
          timeZone: event.timeZone,
        },
        end: {
          dateTime: event.end.toISOString(),
          timeZone: event.timeZone,
        },
        attendees: [{ email: event.attendeeEmail }],
        conferenceData: {
          createRequest: {
            requestId: `interview-${Date.now()}`,
            conferenceSolutionKey: { type: "hangoutsMeet" },
          },
        },
        reminders: {
          useDefault: false,
          overrides: [
            { method: "email", minutes: 60 },
            { method: "popup", minutes: 15 },
          ],
        },
      }),
    }
  );

  if (!response.ok) {
    const error = await response.text();
    throw new Error(`Event creation failed: ${error}`);
  }

  const createdEvent: CalendarEvent = await response.json();
  const meetLink = createdEvent.conferenceData?.entryPoints?.find(
    (ep) => ep.entryPointType === "video"
  )?.uri;

  return {
    eventId: createdEvent.id,
    meetLink,
  };
}

/**
 * Cancel (delete) a calendar event
 */
export async function cancelCalendarEvent(
  accessToken: string,
  calendarId: string,
  eventId: string
): Promise<void> {
  const response = await fetch(
    `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(calendarId)}/events/${encodeURIComponent(eventId)}`,
    {
      method: "DELETE",
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
    }
  );

  // 404 is ok - event might already be deleted
  if (!response.ok && response.status !== 404) {
    const error = await response.text();
    throw new Error(`Event cancellation failed: ${error}`);
  }
}
```

**Step 2: Commit**

```bash
git add src/lib/google/calendar.ts
git commit -m "feat(google): add Calendar API client

Includes FreeBusy queries, event creation with Meet links,
and event cancellation with automatic token refresh.

Co-Authored-By: Claude Opus 4.5 <noreply@anthropic.com>"
```

---

### Task 2.3: Google OAuth Callback API Route

**Files:**
- Create: `src/app/api/auth/google/callback/route.ts`

**Step 1: Write the OAuth callback handler**

```typescript
import { NextRequest, NextResponse } from "next/server";

import { addMinutes } from "date-fns";

import { exchangeCodeForTokens } from "@/lib/google/config";
import { createServiceClient } from "@/lib/supabase/server";

export async function GET(request: NextRequest) {
  const searchParams = request.nextUrl.searchParams;
  const code = searchParams.get("code");
  const state = searchParams.get("state");
  const error = searchParams.get("error");

  // Handle OAuth errors
  if (error) {
    return NextResponse.redirect(
      new URL(`/admin/settings/scheduling?error=${encodeURIComponent(error)}`, request.url)
    );
  }

  if (!code || !state) {
    return NextResponse.redirect(
      new URL("/admin/settings/scheduling?error=missing_params", request.url)
    );
  }

  try {
    // Verify state matches (contains user_id)
    const userId = state;
    const supabase = createServiceClient();

    // Check user exists and is admin
    const { data: profile } = await supabase
      .from("profiles")
      .select("id, role")
      .eq("id", userId)
      .single();

    if (!profile || !["admin", "super_admin"].includes(profile.role)) {
      return NextResponse.redirect(
        new URL("/admin/settings/scheduling?error=unauthorized", request.url)
      );
    }

    // Exchange code for tokens
    const tokens = await exchangeCodeForTokens(code);
    const expiresAt = addMinutes(new Date(), Math.floor(tokens.expires_in / 60) - 5);

    // Upsert interviewer record with tokens
    const { error: upsertError } = await supabase
      .from("interviewers")
      .upsert(
        {
          user_id: userId,
          google_access_token: tokens.access_token,
          google_refresh_token: tokens.refresh_token,
          google_token_expires_at: expiresAt.toISOString(),
          is_active: true,
        },
        { onConflict: "user_id" }
      );

    if (upsertError) {
      throw upsertError;
    }

    return NextResponse.redirect(
      new URL("/admin/settings/scheduling?success=connected", request.url)
    );
  } catch (err) {
    console.error("Google OAuth callback error:", err);
    return NextResponse.redirect(
      new URL("/admin/settings/scheduling?error=exchange_failed", request.url)
    );
  }
}
```

**Step 2: Commit**

```bash
git add src/app/api/auth/google/callback/route.ts
git commit -m "feat(api): add Google OAuth callback handler

Exchanges authorization code for tokens and stores in
interviewers table with automatic expiration tracking.

Co-Authored-By: Claude Opus 4.5 <noreply@anthropic.com>"
```

---

## Phase 3: Slot Calculation Engine

### Task 3.1: Availability Calculation Logic

**Files:**
- Create: `src/lib/scheduling/slots.ts`

**Step 1: Write the slot calculation engine**

```typescript
// Interview slot calculation engine
// Computes available time slots based on interviewer availability,
// overrides, and Google Calendar busy times

import {
  addDays,
  addMinutes,
  eachDayOfInterval,
  format,
  getDay,
  isBefore,
  isWithinInterval,
  parseISO,
  setHours,
  setMinutes,
  startOfDay,
} from "date-fns";
import { toZonedTime, fromZonedTime } from "date-fns-tz";

import { BusySlot } from "@/lib/google/calendar";

export interface AvailabilityPattern {
  day_of_week: number;
  start_time: string; // "HH:mm:ss"
  end_time: string;
  timezone: string;
}

export interface AvailabilityOverride {
  override_date: string; // "YYYY-MM-DD"
  override_type: "block" | "available";
  start_time: string | null;
  end_time: string | null;
}

export interface BookingConfig {
  duration_minutes: number;
  buffer_before_minutes: number;
  buffer_after_minutes: number;
  min_notice_hours: number;
  max_days_ahead: number;
}

export interface TimeSlot {
  start: Date;
  end: Date;
  interviewerId: string;
}

/**
 * Parse time string "HH:mm:ss" into hours and minutes
 */
function parseTime(time: string): { hours: number; minutes: number } {
  const [hours, minutes] = time.split(":").map(Number);
  return { hours, minutes };
}

/**
 * Get available time ranges for a specific day based on patterns and overrides
 */
function getAvailabilityForDate(
  date: Date,
  patterns: AvailabilityPattern[],
  overrides: AvailabilityOverride[]
): Array<{ start: Date; end: Date; timezone: string }> {
  const dateStr = format(date, "yyyy-MM-dd");
  const dayOfWeek = getDay(date);

  // Check for date-specific overrides first
  const dateOverrides = overrides.filter((o) => o.override_date === dateStr);

  // If there's a block override, no availability
  if (dateOverrides.some((o) => o.override_type === "block")) {
    return [];
  }

  // If there are 'available' overrides, use those instead of patterns
  const availableOverrides = dateOverrides.filter((o) => o.override_type === "available");
  if (availableOverrides.length > 0) {
    return availableOverrides
      .filter((o) => o.start_time && o.end_time)
      .map((o) => {
        const { hours: startHours, minutes: startMinutes } = parseTime(o.start_time!);
        const { hours: endHours, minutes: endMinutes } = parseTime(o.end_time!);

        // Assume PST for overrides (could make this configurable)
        const timezone = "America/Los_Angeles";
        const dayStart = startOfDay(date);

        return {
          start: fromZonedTime(setMinutes(setHours(dayStart, startHours), startMinutes), timezone),
          end: fromZonedTime(setMinutes(setHours(dayStart, endHours), endMinutes), timezone),
          timezone,
        };
      });
  }

  // Use regular patterns for this day of week
  const dayPatterns = patterns.filter((p) => p.day_of_week === dayOfWeek);

  return dayPatterns.map((pattern) => {
    const { hours: startHours, minutes: startMinutes } = parseTime(pattern.start_time);
    const { hours: endHours, minutes: endMinutes } = parseTime(pattern.end_time);

    const dayStart = startOfDay(date);

    return {
      start: fromZonedTime(setMinutes(setHours(dayStart, startHours), startMinutes), pattern.timezone),
      end: fromZonedTime(setMinutes(setHours(dayStart, endHours), endMinutes), pattern.timezone),
      timezone: pattern.timezone,
    };
  });
}

/**
 * Check if a time slot conflicts with any busy period
 */
function conflictsWithBusy(slot: { start: Date; end: Date }, busySlots: BusySlot[]): boolean {
  return busySlots.some((busy) => {
    // Conflict if slot overlaps with busy period
    return slot.start < busy.end && slot.end > busy.start;
  });
}

/**
 * Generate available interview slots for an interviewer
 */
export function generateSlots(
  interviewerId: string,
  patterns: AvailabilityPattern[],
  overrides: AvailabilityOverride[],
  busySlots: BusySlot[],
  existingBookings: Array<{ starts_at: string; ends_at: string }>,
  config: BookingConfig,
  candidateTimezone: string
): TimeSlot[] {
  const slots: TimeSlot[] = [];
  const now = new Date();

  // Calculate date range
  const minStartTime = addMinutes(now, config.min_notice_hours * 60);
  const startDate = startOfDay(minStartTime);
  const endDate = addDays(startOfDay(now), config.max_days_ahead);

  // Convert existing bookings to busy slots
  const bookingBusySlots: BusySlot[] = existingBookings.map((b) => ({
    start: addMinutes(parseISO(b.starts_at), -config.buffer_before_minutes),
    end: addMinutes(parseISO(b.ends_at), config.buffer_after_minutes),
  }));

  const allBusySlots = [...busySlots, ...bookingBusySlots];

  // Iterate through each day
  const days = eachDayOfInterval({ start: startDate, end: endDate });

  for (const day of days) {
    const availableRanges = getAvailabilityForDate(day, patterns, overrides);

    for (const range of availableRanges) {
      // Generate slots within this availability range
      let slotStart = range.start;
      const totalSlotDuration = config.duration_minutes + config.buffer_after_minutes;

      while (addMinutes(slotStart, totalSlotDuration) <= range.end) {
        const slotEnd = addMinutes(slotStart, config.duration_minutes);
        const slotWithBuffer = {
          start: addMinutes(slotStart, -config.buffer_before_minutes),
          end: addMinutes(slotEnd, config.buffer_after_minutes),
        };

        // Check constraints
        const isAfterMinNotice = slotStart >= minStartTime;
        const noConflicts = !conflictsWithBusy(slotWithBuffer, allBusySlots);

        if (isAfterMinNotice && noConflicts) {
          slots.push({
            start: slotStart,
            end: slotEnd,
            interviewerId,
          });
        }

        // Move to next potential slot
        slotStart = addMinutes(slotStart, 30); // 30-minute increments
      }
    }
  }

  return slots;
}

/**
 * Format slots for API response with candidate's timezone
 */
export function formatSlotsForTimezone(
  slots: TimeSlot[],
  timezone: string
): Array<{
  start: string;
  end: string;
  startLocal: string;
  endLocal: string;
  interviewerId: string;
}> {
  return slots.map((slot) => {
    const startLocal = toZonedTime(slot.start, timezone);
    const endLocal = toZonedTime(slot.end, timezone);

    return {
      start: slot.start.toISOString(),
      end: slot.end.toISOString(),
      startLocal: format(startLocal, "yyyy-MM-dd'T'HH:mm:ss"),
      endLocal: format(endLocal, "yyyy-MM-dd'T'HH:mm:ss"),
      interviewerId: slot.interviewerId,
    };
  });
}

/**
 * Select best interviewer for a slot using round-robin
 */
export function selectInterviewer(
  slots: TimeSlot[],
  workloads: Array<{ interviewer_id: string; pending_interviews: number; last_assigned_at: string | null }>
): string | null {
  if (slots.length === 0) return null;

  // Get unique interviewer IDs that have this slot available
  const availableInterviewerIds = [...new Set(slots.map((s) => s.interviewerId))];

  // Filter workloads to only available interviewers
  const availableWorkloads = workloads.filter((w) =>
    availableInterviewerIds.includes(w.interviewer_id)
  );

  if (availableWorkloads.length === 0) return null;

  // Sort by fewest pending interviews, then by longest since last assignment
  availableWorkloads.sort((a, b) => {
    if (a.pending_interviews !== b.pending_interviews) {
      return a.pending_interviews - b.pending_interviews;
    }
    // Null last_assigned_at means never assigned - prioritize these
    if (!a.last_assigned_at && b.last_assigned_at) return -1;
    if (a.last_assigned_at && !b.last_assigned_at) return 1;
    if (!a.last_assigned_at && !b.last_assigned_at) return 0;
    return new Date(a.last_assigned_at!).getTime() - new Date(b.last_assigned_at!).getTime();
  });

  return availableWorkloads[0].interviewer_id;
}
```

**Step 2: Run tests**

Run: `pnpm test src/lib/scheduling/slots.test.ts`

**Step 3: Commit**

```bash
git add src/lib/scheduling/slots.ts
git commit -m "feat(scheduling): add slot calculation engine

Computes available interview slots from availability patterns,
date overrides, calendar busy times, and existing bookings.
Includes round-robin interviewer selection.

Co-Authored-By: Claude Opus 4.5 <noreply@anthropic.com>"
```

---

### Task 3.2: Slot Calculation Tests

**Files:**
- Create: `src/lib/scheduling/slots.test.ts`

**Step 1: Write comprehensive tests**

```typescript
import { describe, expect, it } from "vitest";

import { addDays, addHours, startOfDay, setHours } from "date-fns";

import {
  AvailabilityOverride,
  AvailabilityPattern,
  BookingConfig,
  generateSlots,
  selectInterviewer,
} from "./slots";

const defaultConfig: BookingConfig = {
  duration_minutes: 45,
  buffer_before_minutes: 0,
  buffer_after_minutes: 15,
  min_notice_hours: 24,
  max_days_ahead: 14,
};

describe("generateSlots", () => {
  it("generates slots from availability patterns", () => {
    const tomorrow = addDays(startOfDay(new Date()), 2);
    const dayOfWeek = tomorrow.getDay();

    const patterns: AvailabilityPattern[] = [
      {
        day_of_week: dayOfWeek,
        start_time: "09:00:00",
        end_time: "12:00:00",
        timezone: "America/Los_Angeles",
      },
    ];

    const slots = generateSlots(
      "interviewer-1",
      patterns,
      [],
      [],
      [],
      defaultConfig,
      "America/Los_Angeles"
    );

    // Should generate slots in 30-minute increments
    // 9:00-12:00 = 3 hours, with 45min+15min buffer = 1 hour per slot
    // Starting times: 9:00, 9:30, 10:00, 10:30, 11:00 (11:30 wouldn't fit)
    expect(slots.length).toBeGreaterThan(0);
    expect(slots.every((s) => s.interviewerId === "interviewer-1")).toBe(true);
  });

  it("respects block overrides", () => {
    const tomorrow = addDays(startOfDay(new Date()), 2);
    const dayOfWeek = tomorrow.getDay();

    const patterns: AvailabilityPattern[] = [
      {
        day_of_week: dayOfWeek,
        start_time: "09:00:00",
        end_time: "17:00:00",
        timezone: "America/Los_Angeles",
      },
    ];

    const overrides: AvailabilityOverride[] = [
      {
        override_date: tomorrow.toISOString().split("T")[0],
        override_type: "block",
        start_time: null,
        end_time: null,
      },
    ];

    const slots = generateSlots(
      "interviewer-1",
      patterns,
      overrides,
      [],
      [],
      defaultConfig,
      "America/Los_Angeles"
    );

    // Should have no slots on the blocked day
    const tomorrowSlots = slots.filter(
      (s) => s.start >= tomorrow && s.start < addDays(tomorrow, 1)
    );
    expect(tomorrowSlots.length).toBe(0);
  });

  it("excludes slots that conflict with busy times", () => {
    const tomorrow = addDays(startOfDay(new Date()), 2);
    const dayOfWeek = tomorrow.getDay();

    const patterns: AvailabilityPattern[] = [
      {
        day_of_week: dayOfWeek,
        start_time: "09:00:00",
        end_time: "12:00:00",
        timezone: "UTC",
      },
    ];

    // Block 10:00-11:00 with a busy slot
    const busyStart = setHours(tomorrow, 10);
    const busyEnd = setHours(tomorrow, 11);

    const slots = generateSlots(
      "interviewer-1",
      patterns,
      [],
      [{ start: busyStart, end: busyEnd }],
      [],
      { ...defaultConfig, min_notice_hours: 0 },
      "UTC"
    );

    // Slots starting at 10:00, 10:30 should be excluded
    const conflictingSlots = slots.filter(
      (s) => s.start >= busyStart && s.start < busyEnd
    );
    expect(conflictingSlots.length).toBe(0);
  });

  it("respects minimum notice time", () => {
    const now = new Date();
    const dayOfWeek = now.getDay();

    const patterns: AvailabilityPattern[] = [
      {
        day_of_week: dayOfWeek,
        start_time: "00:00:00",
        end_time: "23:59:00",
        timezone: "UTC",
      },
    ];

    const slots = generateSlots(
      "interviewer-1",
      patterns,
      [],
      [],
      [],
      { ...defaultConfig, min_notice_hours: 48 },
      "UTC"
    );

    // All slots should be at least 48 hours in the future
    const minTime = addHours(now, 48);
    expect(slots.every((s) => s.start >= minTime)).toBe(true);
  });
});

describe("selectInterviewer", () => {
  it("selects interviewer with fewest pending interviews", () => {
    const slots = [
      { start: new Date(), end: new Date(), interviewerId: "a" },
      { start: new Date(), end: new Date(), interviewerId: "b" },
    ];

    const workloads = [
      { interviewer_id: "a", pending_interviews: 5, last_assigned_at: null },
      { interviewer_id: "b", pending_interviews: 2, last_assigned_at: null },
    ];

    const selected = selectInterviewer(slots, workloads);
    expect(selected).toBe("b");
  });

  it("breaks ties using last_assigned_at", () => {
    const slots = [
      { start: new Date(), end: new Date(), interviewerId: "a" },
      { start: new Date(), end: new Date(), interviewerId: "b" },
    ];

    const workloads = [
      { interviewer_id: "a", pending_interviews: 2, last_assigned_at: "2024-01-15T10:00:00Z" },
      { interviewer_id: "b", pending_interviews: 2, last_assigned_at: "2024-01-10T10:00:00Z" },
    ];

    const selected = selectInterviewer(slots, workloads);
    // b was assigned longer ago, so should be selected
    expect(selected).toBe("b");
  });

  it("prioritizes never-assigned interviewers", () => {
    const slots = [
      { start: new Date(), end: new Date(), interviewerId: "a" },
      { start: new Date(), end: new Date(), interviewerId: "b" },
    ];

    const workloads = [
      { interviewer_id: "a", pending_interviews: 2, last_assigned_at: "2024-01-15T10:00:00Z" },
      { interviewer_id: "b", pending_interviews: 2, last_assigned_at: null },
    ];

    const selected = selectInterviewer(slots, workloads);
    expect(selected).toBe("b");
  });

  it("returns null when no slots available", () => {
    const selected = selectInterviewer([], []);
    expect(selected).toBeNull();
  });
});
```

**Step 2: Run the tests**

Run: `pnpm test src/lib/scheduling/slots.test.ts`
Expected: All tests pass

**Step 3: Commit**

```bash
git add src/lib/scheduling/slots.test.ts
git commit -m "test(scheduling): add slot calculation tests

Covers availability patterns, overrides, busy time conflicts,
minimum notice enforcement, and interviewer selection logic.

Co-Authored-By: Claude Opus 4.5 <noreply@anthropic.com>"
```

---

## Phase 4: Public Booking API

### Task 4.1: Available Slots API

**Files:**
- Create: `src/app/api/booking/[slug]/slots/route.ts`

**Step 1: Write the slots endpoint**

```typescript
import { NextRequest, NextResponse } from "next/server";

import { addDays } from "date-fns";

import { getFreeBusy, getValidAccessToken, InterviewerWithTokens } from "@/lib/google/calendar";
import { formatSlotsForTimezone, generateSlots } from "@/lib/scheduling/slots";
import { createServiceClient } from "@/lib/supabase/server";

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ slug: string }> }
) {
  const { slug } = await params;
  const timezone = request.nextUrl.searchParams.get("timezone") || "America/Los_Angeles";

  const supabase = createServiceClient();

  // Get booking link configuration
  const { data: bookingLink, error: linkError } = await supabase
    .from("booking_links")
    .select("*")
    .eq("slug", slug)
    .eq("is_active", true)
    .single();

  if (linkError || !bookingLink) {
    return NextResponse.json({ error: "Booking link not found" }, { status: 404 });
  }

  // Get all active interviewers with their availability
  const { data: interviewers, error: interviewersError } = await supabase
    .from("interviewers")
    .select(`
      id,
      user_id,
      google_access_token,
      google_refresh_token,
      google_token_expires_at,
      google_calendar_id,
      interviewer_availability (
        day_of_week,
        start_time,
        end_time,
        timezone
      ),
      availability_overrides (
        override_date,
        override_type,
        start_time,
        end_time
      )
    `)
    .eq("is_active", true);

  if (interviewersError) {
    console.error("Failed to fetch interviewers:", interviewersError);
    return NextResponse.json({ error: "Failed to fetch availability" }, { status: 500 });
  }

  if (!interviewers || interviewers.length === 0) {
    return NextResponse.json({ slots: [] });
  }

  // Get existing bookings for conflict checking
  const now = new Date();
  const maxDate = addDays(now, bookingLink.max_days_ahead);

  const { data: existingBookings } = await supabase
    .from("interview_bookings")
    .select("interviewer_id, starts_at, ends_at")
    .eq("status", "confirmed")
    .gte("starts_at", now.toISOString())
    .lte("starts_at", maxDate.toISOString());

  // Generate slots for each interviewer
  const allSlots = [];

  for (const interviewer of interviewers) {
    // Skip if no Google Calendar connected
    if (!interviewer.google_access_token) {
      continue;
    }

    // Skip if no availability patterns
    if (!interviewer.interviewer_availability?.length) {
      continue;
    }

    try {
      // Get fresh access token
      const accessToken = await getValidAccessToken(
        interviewer as InterviewerWithTokens,
        async (tokens) => {
          await supabase
            .from("interviewers")
            .update({
              google_access_token: tokens.access_token,
              google_token_expires_at: tokens.expires_at.toISOString(),
            })
            .eq("id", interviewer.id);
        }
      );

      // Query Google Calendar for busy times
      const busySlots = await getFreeBusy(
        accessToken,
        interviewer.google_calendar_id,
        now,
        maxDate
      );

      // Filter existing bookings for this interviewer
      const interviewerBookings = (existingBookings || [])
        .filter((b) => b.interviewer_id === interviewer.id)
        .map((b) => ({ starts_at: b.starts_at, ends_at: b.ends_at }));

      // Generate available slots
      const slots = generateSlots(
        interviewer.id,
        interviewer.interviewer_availability,
        interviewer.availability_overrides || [],
        busySlots,
        interviewerBookings,
        {
          duration_minutes: bookingLink.duration_minutes,
          buffer_before_minutes: bookingLink.buffer_before_minutes,
          buffer_after_minutes: bookingLink.buffer_after_minutes,
          min_notice_hours: bookingLink.min_notice_hours,
          max_days_ahead: bookingLink.max_days_ahead,
        },
        timezone
      );

      allSlots.push(...slots);
    } catch (error) {
      console.error(`Failed to get slots for interviewer ${interviewer.id}:`, error);
      // Continue with other interviewers
    }
  }

  // Sort by start time and deduplicate
  const uniqueSlots = Array.from(
    new Map(allSlots.map((s) => [`${s.start.toISOString()}-${s.interviewerId}`, s])).values()
  ).sort((a, b) => a.start.getTime() - b.start.getTime());

  // Format for response
  const formattedSlots = formatSlotsForTimezone(uniqueSlots, timezone);

  return NextResponse.json({
    slots: formattedSlots,
    bookingLink: {
      title: bookingLink.title,
      description: bookingLink.description,
      duration_minutes: bookingLink.duration_minutes,
    },
  });
}
```

**Step 2: Commit**

```bash
git add src/app/api/booking/[slug]/slots/route.ts
git commit -m "feat(api): add available slots endpoint

GET /api/booking/[slug]/slots returns available interview times
computed from interviewer availability minus calendar busy times.

Co-Authored-By: Claude Opus 4.5 <noreply@anthropic.com>"
```

---

### Task 4.2: Create Booking API

**Files:**
- Create: `src/app/api/booking/[slug]/route.ts`

**Step 1: Write the booking creation endpoint**

```typescript
import { NextRequest, NextResponse } from "next/server";

import { parseISO } from "date-fns";
import { z } from "zod";

import { createCalendarEvent, getValidAccessToken, InterviewerWithTokens } from "@/lib/google/calendar";
import { selectInterviewer } from "@/lib/scheduling/slots";
import { createServiceClient } from "@/lib/supabase/server";
import { sendEmail } from "@/lib/email/client";
import { InterviewConfirmationEmail } from "@/lib/email/templates/interview-confirmation";

const bookingSchema = z.object({
  applicationId: z.string().uuid(),
  slotStart: z.string().datetime(),
  candidateName: z.string().min(1),
  candidateEmail: z.string().email(),
  candidateTimezone: z.string(),
  interviewerId: z.string().uuid().optional(),
});

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ slug: string }> }
) {
  const { slug } = await params;

  let body;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const parsed = bookingSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Validation failed", details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const { applicationId, slotStart, candidateName, candidateEmail, candidateTimezone, interviewerId } = parsed.data;
  const supabase = createServiceClient();

  // Get booking link configuration
  const { data: bookingLink, error: linkError } = await supabase
    .from("booking_links")
    .select("*")
    .eq("slug", slug)
    .eq("is_active", true)
    .single();

  if (linkError || !bookingLink) {
    return NextResponse.json({ error: "Booking link not found" }, { status: 404 });
  }

  // Verify application exists and is in correct status
  const { data: application, error: appError } = await supabase
    .from("applications")
    .select("id, user_id, status")
    .eq("id", applicationId)
    .single();

  if (appError || !application) {
    return NextResponse.json({ error: "Application not found" }, { status: 404 });
  }

  if (application.status !== "invite_sent") {
    return NextResponse.json(
      { error: "Application is not in interview scheduling status" },
      { status: 400 }
    );
  }

  // Check for existing confirmed booking
  const { data: existingBooking } = await supabase
    .from("interview_bookings")
    .select("id")
    .eq("application_id", applicationId)
    .eq("status", "confirmed")
    .single();

  if (existingBooking) {
    return NextResponse.json(
      { error: "An interview is already scheduled for this application" },
      { status: 409 }
    );
  }

  // Get interviewer (either specified or via round-robin)
  let selectedInterviewerId = interviewerId;

  if (!selectedInterviewerId) {
    // Get workload data for round-robin
    const { data: workloads } = await supabase
      .from("interviewer_workload")
      .select("interviewer_id, pending_interviews, last_assigned_at");

    if (!workloads || workloads.length === 0) {
      return NextResponse.json({ error: "No interviewers available" }, { status: 503 });
    }

    // Get interviewers available at this slot
    const { data: availableInterviewers } = await supabase
      .from("interviewers")
      .select("id")
      .eq("is_active", true);

    const slots = (availableInterviewers || []).map((i) => ({
      start: parseISO(slotStart),
      end: parseISO(slotStart),
      interviewerId: i.id,
    }));

    selectedInterviewerId = selectInterviewer(slots, workloads);

    if (!selectedInterviewerId) {
      return NextResponse.json({ error: "No interviewer available for this slot" }, { status: 503 });
    }
  }

  // Get interviewer details
  const { data: interviewer, error: interviewerError } = await supabase
    .from("interviewers")
    .select(`
      *,
      profile:profiles!user_id(name, email)
    `)
    .eq("id", selectedInterviewerId)
    .single();

  if (interviewerError || !interviewer) {
    return NextResponse.json({ error: "Interviewer not found" }, { status: 404 });
  }

  // Calculate end time
  const startsAt = parseISO(slotStart);
  const endsAt = new Date(startsAt.getTime() + bookingLink.duration_minutes * 60 * 1000);

  // Create Google Calendar event
  let googleEventId: string | undefined;
  let meetLink: string | undefined;

  if (interviewer.google_access_token) {
    try {
      const accessToken = await getValidAccessToken(
        interviewer as InterviewerWithTokens,
        async (tokens) => {
          await supabase
            .from("interviewers")
            .update({
              google_access_token: tokens.access_token,
              google_token_expires_at: tokens.expires_at.toISOString(),
            })
            .eq("id", interviewer.id);
        }
      );

      const event = await createCalendarEvent(accessToken, interviewer.google_calendar_id, {
        summary: `Interview: ${candidateName} - Waffles & House`,
        description: `Interview with ${candidateName} (${candidateEmail}) for Waffles & House membership.\n\nApplication ID: ${applicationId}`,
        start: startsAt,
        end: endsAt,
        attendeeEmail: candidateEmail,
        timeZone: interviewer.profile?.email ? "America/Los_Angeles" : candidateTimezone,
      });

      googleEventId = event.eventId;
      meetLink = event.meetLink;
    } catch (error) {
      console.error("Failed to create calendar event:", error);
      // Continue without calendar event - booking still valid
    }
  }

  // Create booking record
  const { data: booking, error: bookingError } = await supabase
    .from("interview_bookings")
    .insert({
      booking_link_id: bookingLink.id,
      application_id: applicationId,
      interviewer_id: selectedInterviewerId,
      candidate_name: candidateName,
      candidate_email: candidateEmail,
      starts_at: startsAt.toISOString(),
      ends_at: endsAt.toISOString(),
      candidate_timezone: candidateTimezone,
      google_event_id: googleEventId,
      status: "confirmed",
    })
    .select()
    .single();

  if (bookingError) {
    console.error("Failed to create booking:", bookingError);
    return NextResponse.json({ error: "Failed to create booking" }, { status: 500 });
  }

  // Update application status
  await supabase
    .from("applications")
    .update({
      status: "interview_scheduled",
      interview_scheduled_at: startsAt.toISOString(),
      assigned_interviewer_id: interviewer.user_id,
    })
    .eq("id", applicationId);

  // Send confirmation email to candidate
  await sendEmail({
    to: candidateEmail,
    subject: "Interview Confirmed - Waffles & House",
    react: InterviewConfirmationEmail({
      candidateName,
      interviewerName: interviewer.profile?.name || "Our team",
      startsAt,
      timezone: candidateTimezone,
      meetLink,
      duration: bookingLink.duration_minutes,
    }),
    memberId: application.user_id,
    emailType: "interview_confirmation",
  });

  // Send notification to interviewer
  if (interviewer.profile?.email) {
    await sendEmail({
      to: interviewer.profile.email,
      subject: `New Interview Scheduled: ${candidateName}`,
      react: InterviewConfirmationEmail({
        candidateName,
        interviewerName: interviewer.profile.name,
        startsAt,
        timezone: "America/Los_Angeles",
        meetLink,
        duration: bookingLink.duration_minutes,
        isInterviewerCopy: true,
      }),
      memberId: interviewer.user_id,
      emailType: "interview_notification",
    });
  }

  return NextResponse.json({
    booking: {
      id: booking.id,
      startsAt: booking.starts_at,
      endsAt: booking.ends_at,
      meetLink,
    },
  }, { status: 201 });
}
```

**Step 2: Commit**

```bash
git add src/app/api/booking/[slug]/route.ts
git commit -m "feat(api): add booking creation endpoint

POST /api/booking/[slug] creates interview booking with
automatic interviewer assignment, calendar event creation,
and confirmation emails.

Co-Authored-By: Claude Opus 4.5 <noreply@anthropic.com>"
```

---

### Task 4.3: Interview Confirmation Email Template

**Files:**
- Create: `src/lib/email/templates/interview-confirmation.tsx`

**Step 1: Write the email template**

```typescript
import { Link, Section, Text } from "@react-email/components";

import { format } from "date-fns";
import { toZonedTime } from "date-fns-tz";

import { BaseTemplate, styles } from "./base-template";

interface InterviewConfirmationProps {
  candidateName: string;
  interviewerName: string;
  startsAt: Date;
  timezone: string;
  meetLink?: string;
  duration: number;
  isInterviewerCopy?: boolean;
}

export function InterviewConfirmationEmail({
  candidateName,
  interviewerName,
  startsAt,
  timezone,
  meetLink,
  duration,
  isInterviewerCopy,
}: InterviewConfirmationProps) {
  const localTime = toZonedTime(startsAt, timezone);
  const formattedDate = format(localTime, "EEEE, MMMM d, yyyy");
  const formattedTime = format(localTime, "h:mm a");

  if (isInterviewerCopy) {
    return (
      <BaseTemplate preview={`Interview scheduled with ${candidateName}`}>
        <Text style={styles.heading}>New Interview Scheduled</Text>

        <Text style={styles.paragraph}>Hi {interviewerName},</Text>

        <Text style={styles.paragraph}>
          You have a new interview scheduled with <strong>{candidateName}</strong>.
        </Text>

        <Section style={styles.highlight}>
          <Text style={{ ...styles.paragraph, margin: 0, fontWeight: "bold" }}>
            {formattedDate}
          </Text>
          <Text style={{ ...styles.paragraph, margin: "4px 0 0" }}>
            {formattedTime} ({timezone}) &bull; {duration} minutes
          </Text>
        </Section>

        {meetLink && (
          <Link href={meetLink} style={styles.button}>
            Join Google Meet
          </Link>
        )}

        <Text style={styles.paragraph}>
          <strong>Reminder:</strong> Review the applicant&apos;s profile before the call.
          Use the Interview Guide panel for the conversation script and red flags to watch for.
        </Text>
      </BaseTemplate>
    );
  }

  return (
    <BaseTemplate preview="Your Waffles & House interview is confirmed!">
      <Text style={styles.heading}>Interview Confirmed!</Text>

      <Text style={styles.paragraph}>Hi {candidateName},</Text>

      <Text style={styles.paragraph}>
        Awesome news! Your interview with Waffles &amp; House is all set. We&apos;re looking forward
        to meeting you!
      </Text>

      <Section style={styles.highlight}>
        <Text style={{ ...styles.paragraph, margin: 0, fontWeight: "bold" }}>
          {formattedDate}
        </Text>
        <Text style={{ ...styles.paragraph, margin: "4px 0 0" }}>
          {formattedTime} ({timezone}) &bull; {duration} minutes
        </Text>
        <Text style={{ ...styles.paragraph, margin: "8px 0 0", fontSize: "14px" }}>
          with {interviewerName}
        </Text>
      </Section>

      {meetLink && (
        <Link href={meetLink} style={styles.button}>
          Join Video Call
        </Link>
      )}

      <Text style={styles.paragraph}>
        <strong>What to expect:</strong> This is a casual conversation where we get to know you,
        explain how our camp works, and answer any questions you have. It&apos;s not a job interview
        — we just want to meet the person behind the application!
      </Text>

      <Text style={styles.paragraph}>
        <strong>Pro tip:</strong> Come ready to tell us what excites you about Burning Man and
        any questions you have about camping with us.
      </Text>

      <Text style={styles.paragraph}>
        Need to reschedule? Reply to this email and we&apos;ll help you find a new time.
      </Text>

      <Text style={styles.paragraph}>See you soon! 🧇</Text>
    </BaseTemplate>
  );
}
```

**Step 2: Commit**

```bash
git add src/lib/email/templates/interview-confirmation.tsx
git commit -m "feat(email): add interview confirmation template

Includes both candidate and interviewer versions with
date/time formatting in their respective timezones.

Co-Authored-By: Claude Opus 4.5 <noreply@anthropic.com>"
```

---

## Phase 5: Public Booking Page

### Task 5.1: Booking Page Layout

**Files:**
- Create: `src/app/(public)/book/[slug]/page.tsx`

**Step 1: Write the booking page**

```typescript
import { Metadata } from "next";
import { notFound } from "next/navigation";

import { createServiceClient } from "@/lib/supabase/server";

import { BookingCalendar } from "./booking-calendar";

interface BookingPageProps {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ applicationId?: string }>;
}

export async function generateMetadata({ params }: BookingPageProps): Promise<Metadata> {
  const { slug } = await params;
  const supabase = createServiceClient();

  const { data: bookingLink } = await supabase
    .from("booking_links")
    .select("title, description")
    .eq("slug", slug)
    .eq("is_active", true)
    .single();

  if (!bookingLink) {
    return { title: "Booking Not Found" };
  }

  return {
    title: `${bookingLink.title} | Waffles & House`,
    description: bookingLink.description,
  };
}

export default async function BookingPage({ params, searchParams }: BookingPageProps) {
  const { slug } = await params;
  const { applicationId } = await searchParams;
  const supabase = createServiceClient();

  // Get booking link
  const { data: bookingLink, error } = await supabase
    .from("booking_links")
    .select("*")
    .eq("slug", slug)
    .eq("is_active", true)
    .single();

  if (error || !bookingLink) {
    notFound();
  }

  // If applicationId provided, verify it exists and get applicant info
  let applicant: { id: string; name: string; email: string } | null = null;

  if (applicationId) {
    const { data: application } = await supabase
      .from("applications")
      .select(`
        id,
        status,
        profile:profiles!user_id(name, email)
      `)
      .eq("id", applicationId)
      .single();

    if (application?.status === "invite_sent" && application.profile) {
      applicant = {
        id: application.id,
        name: application.profile.name || "",
        email: application.profile.email || "",
      };
    }
  }

  return (
    <div className="min-h-screen bg-base-200">
      <div className="container mx-auto px-4 py-8 max-w-4xl">
        <div className="text-center mb-8">
          <h1 className="text-3xl font-bold text-foreground mb-2">{bookingLink.title}</h1>
          {bookingLink.description && (
            <p className="text-base-content/70 max-w-xl mx-auto">{bookingLink.description}</p>
          )}
          <p className="text-sm text-base-content/60 mt-2">
            {bookingLink.duration_minutes} minutes
          </p>
        </div>

        <BookingCalendar
          slug={slug}
          duration={bookingLink.duration_minutes}
          applicant={applicant}
        />
      </div>
    </div>
  );
}
```

**Step 2: Commit**

```bash
git add src/app/(public)/book/[slug]/page.tsx
git commit -m "feat(booking): add public booking page layout

Server component that fetches booking link config and
optional applicant info from applicationId query param.

Co-Authored-By: Claude Opus 4.5 <noreply@anthropic.com>"
```

---

### Task 5.2: Booking Calendar Component

**Files:**
- Create: `src/app/(public)/book/[slug]/booking-calendar.tsx`

**Step 1: Write the interactive calendar component**

```typescript
"use client";

import { useEffect, useState } from "react";

import { format, isSameDay, parseISO, startOfDay } from "date-fns";
import { toZonedTime } from "date-fns-tz";
import { Calendar, Clock, Loader2 } from "lucide-react";
import { DayPicker } from "react-day-picker";

import "react-day-picker/style.css";

interface Slot {
  start: string;
  end: string;
  startLocal: string;
  endLocal: string;
  interviewerId: string;
}

interface BookingCalendarProps {
  slug: string;
  duration: number;
  applicant: { id: string; name: string; email: string } | null;
}

export function BookingCalendar({ slug, duration, applicant }: BookingCalendarProps) {
  const [timezone, setTimezone] = useState<string>("");
  const [slots, setSlots] = useState<Slot[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedDate, setSelectedDate] = useState<Date | undefined>();
  const [selectedSlot, setSelectedSlot] = useState<Slot | null>(null);
  const [booking, setBooking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState(false);

  // Form state for non-applicant bookings
  const [name, setName] = useState(applicant?.name || "");
  const [email, setEmail] = useState(applicant?.email || "");

  // Detect timezone on mount
  useEffect(() => {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    setTimezone(tz);
  }, []);

  // Fetch slots when timezone is set
  useEffect(() => {
    if (!timezone) return;

    async function fetchSlots() {
      setLoading(true);
      setError(null);

      try {
        const response = await fetch(
          `/api/booking/${slug}/slots?timezone=${encodeURIComponent(timezone)}`
        );

        if (!response.ok) {
          throw new Error("Failed to load available times");
        }

        const data = await response.json();
        setSlots(data.slots || []);
      } catch (err) {
        setError(err instanceof Error ? err.message : "Something went wrong");
      } finally {
        setLoading(false);
      }
    }

    fetchSlots();
  }, [slug, timezone]);

  // Get dates that have available slots
  const availableDates = new Set(
    slots.map((slot) => startOfDay(parseISO(slot.startLocal)).toISOString())
  );

  // Get slots for selected date
  const slotsForDate = selectedDate
    ? slots.filter((slot) => isSameDay(parseISO(slot.startLocal), selectedDate))
    : [];

  // Handle booking submission
  async function handleBook() {
    if (!selectedSlot || !name || !email) return;

    setBooking(true);
    setError(null);

    try {
      const response = await fetch(`/api/booking/${slug}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          applicationId: applicant?.id,
          slotStart: selectedSlot.start,
          candidateName: name,
          candidateEmail: email,
          candidateTimezone: timezone,
          interviewerId: selectedSlot.interviewerId,
        }),
      });

      if (!response.ok) {
        const data = await response.json();
        throw new Error(data.error || "Booking failed");
      }

      setSuccess(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Booking failed");
    } finally {
      setBooking(false);
    }
  }

  if (success) {
    return (
      <div className="bg-base-100 rounded-xl shadow-lg p-8 text-center">
        <div className="w-16 h-16 bg-success/20 rounded-full flex items-center justify-center mx-auto mb-4">
          <Calendar className="w-8 h-8 text-success" />
        </div>
        <h2 className="text-2xl font-bold text-foreground mb-2">Interview Scheduled!</h2>
        <p className="text-base-content/70 mb-4">
          We&apos;ve sent a confirmation email to <strong>{email}</strong> with all the details.
        </p>
        <p className="text-sm text-base-content/60">
          Check your email for the video call link. See you soon!
        </p>
      </div>
    );
  }

  return (
    <div className="bg-base-100 rounded-xl shadow-lg overflow-hidden">
      <div className="grid md:grid-cols-2 divide-y md:divide-y-0 md:divide-x divide-base-300">
        {/* Calendar Section */}
        <div className="p-6">
          <h2 className="font-semibold text-foreground mb-4 flex items-center gap-2">
            <Calendar className="w-5 h-5" />
            Select a Date
          </h2>

          {loading ? (
            <div className="flex items-center justify-center py-12">
              <Loader2 className="w-8 h-8 animate-spin text-primary" />
            </div>
          ) : (
            <DayPicker
              mode="single"
              selected={selectedDate}
              onSelect={(date) => {
                setSelectedDate(date);
                setSelectedSlot(null);
              }}
              disabled={(date) =>
                !availableDates.has(startOfDay(date).toISOString())
              }
              className="mx-auto"
            />
          )}

          <div className="mt-4 text-sm text-base-content/60">
            <p>Timezone: {timezone}</p>
          </div>
        </div>

        {/* Time Slots Section */}
        <div className="p-6">
          <h2 className="font-semibold text-foreground mb-4 flex items-center gap-2">
            <Clock className="w-5 h-5" />
            {selectedDate ? format(selectedDate, "EEEE, MMMM d") : "Select a Time"}
          </h2>

          {!selectedDate ? (
            <p className="text-base-content/60 py-8 text-center">
              Please select a date to see available times
            </p>
          ) : slotsForDate.length === 0 ? (
            <p className="text-base-content/60 py-8 text-center">
              No times available on this date
            </p>
          ) : (
            <div className="space-y-2 max-h-64 overflow-y-auto">
              {slotsForDate.map((slot) => {
                const slotTime = parseISO(slot.startLocal);
                const isSelected = selectedSlot?.start === slot.start;

                return (
                  <button
                    key={slot.start}
                    onClick={() => setSelectedSlot(slot)}
                    className={`w-full px-4 py-3 rounded-lg border text-left transition-colors ${
                      isSelected
                        ? "border-primary bg-primary/10 text-primary"
                        : "border-base-300 hover:border-primary hover:bg-base-200"
                    }`}
                  >
                    {format(slotTime, "h:mm a")}
                  </button>
                );
              })}
            </div>
          )}

          {selectedSlot && (
            <div className="mt-6 pt-6 border-t border-base-300 space-y-4">
              {!applicant && (
                <>
                  <fieldset className="fieldset">
                    <label className="fieldset-legend text-foreground">Your Name</label>
                    <input
                      type="text"
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      className="input input-bordered w-full"
                      placeholder="Jane Doe"
                      required
                    />
                  </fieldset>

                  <fieldset className="fieldset">
                    <label className="fieldset-legend text-foreground">Email Address</label>
                    <input
                      type="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      className="input input-bordered w-full"
                      placeholder="jane@example.com"
                      required
                    />
                  </fieldset>
                </>
              )}

              {error && (
                <div className="alert alert-error">
                  <span>{error}</span>
                </div>
              )}

              <button
                onClick={handleBook}
                disabled={booking || !name || !email}
                className="btn btn-primary w-full"
              >
                {booking ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin mr-2" />
                    Scheduling...
                  </>
                ) : (
                  `Confirm ${duration} Minute Interview`
                )}
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
```

**Step 2: Commit**

```bash
git add src/app/(public)/book/[slug]/booking-calendar.tsx
git commit -m "feat(booking): add interactive calendar component

Client component with timezone detection, date picker,
time slot selection, and booking form submission.

Co-Authored-By: Claude Opus 4.5 <noreply@anthropic.com>"
```

---

## Phase 6: Admin UI

### Task 6.1: Scheduling Settings Page

**Files:**
- Create: `src/app/(portal)/admin/settings/scheduling/page.tsx`

**Step 1: Write the admin scheduling settings page**

```typescript
import { Metadata } from "next";
import { redirect } from "next/navigation";

import { requireAuth } from "@/lib/errors/helpers";
import { createServiceClient } from "@/lib/supabase/server";

import { GoogleConnectButton } from "./google-connect-button";
import { AvailabilityEditor } from "./availability-editor";

export const metadata: Metadata = {
  title: "Interview Scheduling | Admin Settings",
};

export default async function SchedulingSettingsPage() {
  const user = await requireAuth();
  const supabase = createServiceClient();

  // Check if user is an admin
  const { data: profile } = await supabase
    .from("profiles")
    .select("role")
    .eq("id", user.id)
    .single();

  if (!profile || !["admin", "super_admin"].includes(profile.role)) {
    redirect("/member/dashboard");
  }

  // Get interviewer record if exists
  const { data: interviewer } = await supabase
    .from("interviewers")
    .select(`
      *,
      interviewer_availability (
        id,
        day_of_week,
        start_time,
        end_time,
        timezone
      ),
      availability_overrides (
        id,
        override_date,
        override_type,
        start_time,
        end_time,
        reason
      )
    `)
    .eq("user_id", user.id)
    .single();

  const isConnected = !!interviewer?.google_access_token;

  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-2xl font-bold text-foreground">Interview Scheduling</h1>
        <p className="text-base-content/70 mt-1">
          Manage your availability for conducting applicant interviews.
        </p>
      </div>

      {/* Google Calendar Connection */}
      <section className="bg-base-100 rounded-lg border border-base-300 p-6">
        <h2 className="text-lg font-semibold text-foreground mb-4">Google Calendar</h2>

        <GoogleConnectButton
          userId={user.id}
          isConnected={isConnected}
        />

        {isConnected && (
          <p className="text-sm text-success mt-2">
            ✓ Calendar connected. Your availability will sync with your Google Calendar.
          </p>
        )}
      </section>

      {/* Availability Editor */}
      {isConnected && interviewer && (
        <section className="bg-base-100 rounded-lg border border-base-300 p-6">
          <h2 className="text-lg font-semibold text-foreground mb-4">Weekly Availability</h2>
          <p className="text-base-content/70 text-sm mb-6">
            Set your recurring weekly schedule for interviews. Times outside these windows
            will not be available for booking.
          </p>

          <AvailabilityEditor
            interviewerId={interviewer.id}
            initialPatterns={interviewer.interviewer_availability || []}
            initialOverrides={interviewer.availability_overrides || []}
          />
        </section>
      )}

      {!isConnected && (
        <div className="bg-warning/10 border border-warning/30 rounded-lg p-6">
          <h3 className="font-semibold text-warning mb-2">Connect Your Calendar</h3>
          <p className="text-sm text-base-content/70">
            To start conducting interviews, you need to connect your Google Calendar.
            This allows us to check your availability and create interview events automatically.
          </p>
        </div>
      )}
    </div>
  );
}
```

**Step 2: Commit**

```bash
git add src/app/(portal)/admin/settings/scheduling/page.tsx
git commit -m "feat(admin): add scheduling settings page

Shows Google Calendar connection status and availability
editor for admin interviewers.

Co-Authored-By: Claude Opus 4.5 <noreply@anthropic.com>"
```

---

### Task 6.2: Google Connect Button Component

**Files:**
- Create: `src/app/(portal)/admin/settings/scheduling/google-connect-button.tsx`

**Step 1: Write the Google connect button**

```typescript
"use client";

import { useState } from "react";

import { Loader2 } from "lucide-react";

interface GoogleConnectButtonProps {
  userId: string;
  isConnected: boolean;
}

export function GoogleConnectButton({ userId, isConnected }: GoogleConnectButtonProps) {
  const [loading, setLoading] = useState(false);

  async function handleConnect() {
    setLoading(true);

    // Build OAuth URL with user ID as state
    const params = new URLSearchParams({
      client_id: process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID!,
      redirect_uri: `${window.location.origin}/api/auth/google/callback`,
      response_type: "code",
      scope: [
        "https://www.googleapis.com/auth/calendar.readonly",
        "https://www.googleapis.com/auth/calendar.events",
      ].join(" "),
      access_type: "offline",
      prompt: "consent",
      state: userId,
    });

    window.location.href = `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`;
  }

  async function handleDisconnect() {
    if (!confirm("Are you sure you want to disconnect your Google Calendar?")) {
      return;
    }

    setLoading(true);

    try {
      const response = await fetch("/api/auth/google/disconnect", {
        method: "POST",
      });

      if (response.ok) {
        window.location.reload();
      }
    } catch (error) {
      console.error("Failed to disconnect:", error);
    } finally {
      setLoading(false);
    }
  }

  if (isConnected) {
    return (
      <button
        onClick={handleDisconnect}
        disabled={loading}
        className="btn btn-outline btn-error"
      >
        {loading ? (
          <>
            <Loader2 className="w-4 h-4 animate-spin mr-2" />
            Disconnecting...
          </>
        ) : (
          "Disconnect Google Calendar"
        )}
      </button>
    );
  }

  return (
    <button
      onClick={handleConnect}
      disabled={loading}
      className="btn btn-primary"
    >
      {loading ? (
        <>
          <Loader2 className="w-4 h-4 animate-spin mr-2" />
          Connecting...
        </>
      ) : (
        <>
          <svg className="w-5 h-5 mr-2" viewBox="0 0 24 24">
            <path
              fill="currentColor"
              d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
            />
            <path
              fill="currentColor"
              d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
            />
            <path
              fill="currentColor"
              d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
            />
            <path
              fill="currentColor"
              d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
            />
          </svg>
          Connect Google Calendar
        </>
      )}
    </button>
  );
}
```

**Step 2: Commit**

```bash
git add src/app/(portal)/admin/settings/scheduling/google-connect-button.tsx
git commit -m "feat(admin): add Google connect button component

Initiates OAuth flow and handles disconnection.

Co-Authored-By: Claude Opus 4.5 <noreply@anthropic.com>"
```

---

### Task 6.3: Availability Editor Component

**Files:**
- Create: `src/app/(portal)/admin/settings/scheduling/availability-editor.tsx`

**Step 1: Write the availability editor**

```typescript
"use client";

import { useState, useTransition } from "react";

import { format, parse } from "date-fns";
import { Plus, Trash2, Loader2 } from "lucide-react";

import { updateAvailability, deleteAvailability, addOverride, deleteOverride } from "./actions";

const DAYS = [
  { value: 0, label: "Sunday" },
  { value: 1, label: "Monday" },
  { value: 2, label: "Tuesday" },
  { value: 3, label: "Wednesday" },
  { value: 4, label: "Thursday" },
  { value: 5, label: "Friday" },
  { value: 6, label: "Saturday" },
];

interface AvailabilityPattern {
  id: string;
  day_of_week: number;
  start_time: string;
  end_time: string;
  timezone: string;
}

interface AvailabilityOverride {
  id: string;
  override_date: string;
  override_type: "block" | "available";
  start_time: string | null;
  end_time: string | null;
  reason: string | null;
}

interface AvailabilityEditorProps {
  interviewerId: string;
  initialPatterns: AvailabilityPattern[];
  initialOverrides: AvailabilityOverride[];
}

export function AvailabilityEditor({
  interviewerId,
  initialPatterns,
  initialOverrides,
}: AvailabilityEditorProps) {
  const [patterns, setPatterns] = useState(initialPatterns);
  const [overrides, setOverrides] = useState(initialOverrides);
  const [isPending, startTransition] = useTransition();

  // New pattern form state
  const [newDay, setNewDay] = useState(1);
  const [newStart, setNewStart] = useState("09:00");
  const [newEnd, setNewEnd] = useState("17:00");

  // New override form state
  const [overrideDate, setOverrideDate] = useState("");
  const [overrideType, setOverrideType] = useState<"block" | "available">("block");
  const [overrideStart, setOverrideStart] = useState("09:00");
  const [overrideEnd, setOverrideEnd] = useState("17:00");

  function formatTime(time: string): string {
    try {
      const parsed = parse(time, "HH:mm:ss", new Date());
      return format(parsed, "h:mm a");
    } catch {
      return time;
    }
  }

  async function handleAddPattern() {
    startTransition(async () => {
      const result = await updateAvailability(interviewerId, {
        day_of_week: newDay,
        start_time: `${newStart}:00`,
        end_time: `${newEnd}:00`,
        timezone: "America/Los_Angeles",
      });

      if (result.success && result.data) {
        setPatterns([...patterns, result.data]);
      }
    });
  }

  async function handleDeletePattern(id: string) {
    if (!confirm("Remove this availability window?")) return;

    startTransition(async () => {
      const result = await deleteAvailability(id);
      if (result.success) {
        setPatterns(patterns.filter((p) => p.id !== id));
      }
    });
  }

  async function handleAddOverride() {
    if (!overrideDate) return;

    startTransition(async () => {
      const result = await addOverride(interviewerId, {
        override_date: overrideDate,
        override_type: overrideType,
        start_time: overrideType === "available" ? `${overrideStart}:00` : null,
        end_time: overrideType === "available" ? `${overrideEnd}:00` : null,
      });

      if (result.success && result.data) {
        setOverrides([...overrides, result.data]);
        setOverrideDate("");
      }
    });
  }

  async function handleDeleteOverride(id: string) {
    startTransition(async () => {
      const result = await deleteOverride(id);
      if (result.success) {
        setOverrides(overrides.filter((o) => o.id !== id));
      }
    });
  }

  // Group patterns by day
  const patternsByDay = DAYS.map((day) => ({
    ...day,
    patterns: patterns.filter((p) => p.day_of_week === day.value),
  }));

  return (
    <div className="space-y-8">
      {/* Weekly Schedule */}
      <div>
        <h3 className="font-medium text-foreground mb-4">Weekly Schedule</h3>
        <div className="space-y-3">
          {patternsByDay.map((day) => (
            <div key={day.value} className="flex items-start gap-4">
              <div className="w-28 text-sm font-medium text-base-content/70 pt-2">
                {day.label}
              </div>
              <div className="flex-1 space-y-2">
                {day.patterns.length === 0 ? (
                  <span className="text-sm text-base-content/50">Not available</span>
                ) : (
                  day.patterns.map((pattern) => (
                    <div
                      key={pattern.id}
                      className="inline-flex items-center gap-2 bg-primary/10 text-primary px-3 py-1 rounded-full text-sm mr-2"
                    >
                      {formatTime(pattern.start_time)} - {formatTime(pattern.end_time)}
                      <button
                        onClick={() => handleDeletePattern(pattern.id)}
                        className="hover:text-error"
                        disabled={isPending}
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                  ))
                )}
              </div>
            </div>
          ))}
        </div>

        {/* Add pattern form */}
        <div className="mt-6 p-4 bg-base-200 rounded-lg">
          <h4 className="text-sm font-medium text-foreground mb-3">Add Availability Window</h4>
          <div className="flex flex-wrap gap-3 items-end">
            <select
              value={newDay}
              onChange={(e) => setNewDay(Number(e.target.value))}
              className="select select-bordered select-sm"
            >
              {DAYS.map((day) => (
                <option key={day.value} value={day.value}>
                  {day.label}
                </option>
              ))}
            </select>
            <input
              type="time"
              value={newStart}
              onChange={(e) => setNewStart(e.target.value)}
              className="input input-bordered input-sm"
            />
            <span className="text-base-content/60">to</span>
            <input
              type="time"
              value={newEnd}
              onChange={(e) => setNewEnd(e.target.value)}
              className="input input-bordered input-sm"
            />
            <button
              onClick={handleAddPattern}
              disabled={isPending}
              className="btn btn-primary btn-sm"
            >
              {isPending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Plus className="w-4 h-4" />}
              Add
            </button>
          </div>
        </div>
      </div>

      {/* Date Overrides */}
      <div>
        <h3 className="font-medium text-foreground mb-4">Date Overrides</h3>
        <p className="text-sm text-base-content/70 mb-4">
          Block specific dates or add one-time availability outside your regular schedule.
        </p>

        {overrides.length > 0 && (
          <div className="space-y-2 mb-4">
            {overrides.map((override) => (
              <div
                key={override.id}
                className={`flex items-center justify-between p-3 rounded-lg border ${
                  override.override_type === "block"
                    ? "bg-error/10 border-error/30"
                    : "bg-success/10 border-success/30"
                }`}
              >
                <div>
                  <span className="font-medium">
                    {format(new Date(override.override_date), "EEEE, MMM d, yyyy")}
                  </span>
                  {override.override_type === "block" ? (
                    <span className="ml-2 text-error text-sm">Blocked</span>
                  ) : (
                    <span className="ml-2 text-success text-sm">
                      Available {formatTime(override.start_time!)} - {formatTime(override.end_time!)}
                    </span>
                  )}
                </div>
                <button
                  onClick={() => handleDeleteOverride(override.id)}
                  disabled={isPending}
                  className="btn btn-ghost btn-sm text-error"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            ))}
          </div>
        )}

        {/* Add override form */}
        <div className="p-4 bg-base-200 rounded-lg">
          <h4 className="text-sm font-medium text-foreground mb-3">Add Override</h4>
          <div className="flex flex-wrap gap-3 items-end">
            <input
              type="date"
              value={overrideDate}
              onChange={(e) => setOverrideDate(e.target.value)}
              className="input input-bordered input-sm"
              min={format(new Date(), "yyyy-MM-dd")}
            />
            <select
              value={overrideType}
              onChange={(e) => setOverrideType(e.target.value as "block" | "available")}
              className="select select-bordered select-sm"
            >
              <option value="block">Block entire day</option>
              <option value="available">Add availability</option>
            </select>
            {overrideType === "available" && (
              <>
                <input
                  type="time"
                  value={overrideStart}
                  onChange={(e) => setOverrideStart(e.target.value)}
                  className="input input-bordered input-sm"
                />
                <span className="text-base-content/60">to</span>
                <input
                  type="time"
                  value={overrideEnd}
                  onChange={(e) => setOverrideEnd(e.target.value)}
                  className="input input-bordered input-sm"
                />
              </>
            )}
            <button
              onClick={handleAddOverride}
              disabled={isPending || !overrideDate}
              className="btn btn-primary btn-sm"
            >
              {isPending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Plus className="w-4 h-4" />}
              Add Override
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
```

**Step 2: Commit**

```bash
git add src/app/(portal)/admin/settings/scheduling/availability-editor.tsx
git commit -m "feat(admin): add availability editor component

Allows admins to set weekly availability patterns and
date-specific overrides (blocks or additional hours).

Co-Authored-By: Claude Opus 4.5 <noreply@anthropic.com>"
```

---

### Task 6.4: Availability Server Actions

**Files:**
- Create: `src/app/(portal)/admin/settings/scheduling/actions.ts`

**Step 1: Write the server actions**

```typescript
"use server";

import { revalidatePath } from "next/cache";

import { withErrorHandling } from "@/lib/errors/handler";
import { requireAuth, unwrapMutation } from "@/lib/errors/helpers";
import { createServiceClient } from "@/lib/supabase/server";

interface AvailabilityInput {
  day_of_week: number;
  start_time: string;
  end_time: string;
  timezone: string;
}

interface OverrideInput {
  override_date: string;
  override_type: "block" | "available";
  start_time: string | null;
  end_time: string | null;
}

export async function updateAvailability(interviewerId: string, input: AvailabilityInput) {
  return withErrorHandling(
    async () => {
      const user = await requireAuth();
      const supabase = createServiceClient();

      // Verify interviewer belongs to user
      const { data: interviewer } = await supabase
        .from("interviewers")
        .select("id, user_id")
        .eq("id", interviewerId)
        .single();

      if (!interviewer || interviewer.user_id !== user.id) {
        throw new Error("Unauthorized");
      }

      const { data, error } = await supabase
        .from("interviewer_availability")
        .insert({
          interviewer_id: interviewerId,
          ...input,
        })
        .select()
        .single();

      if (error) throw error;

      revalidatePath("/admin/settings/scheduling");
      return data;
    },
    { action: "updateAvailability" }
  );
}

export async function deleteAvailability(availabilityId: string) {
  return withErrorHandling(
    async () => {
      const user = await requireAuth();
      const supabase = createServiceClient();

      // Verify ownership
      const { data: availability } = await supabase
        .from("interviewer_availability")
        .select("id, interviewer:interviewers!interviewer_id(user_id)")
        .eq("id", availabilityId)
        .single();

      if (!availability || availability.interviewer?.user_id !== user.id) {
        throw new Error("Unauthorized");
      }

      const result = await supabase
        .from("interviewer_availability")
        .delete()
        .eq("id", availabilityId);

      unwrapMutation(result);

      revalidatePath("/admin/settings/scheduling");
    },
    { action: "deleteAvailability" }
  );
}

export async function addOverride(interviewerId: string, input: OverrideInput) {
  return withErrorHandling(
    async () => {
      const user = await requireAuth();
      const supabase = createServiceClient();

      // Verify interviewer belongs to user
      const { data: interviewer } = await supabase
        .from("interviewers")
        .select("id, user_id")
        .eq("id", interviewerId)
        .single();

      if (!interviewer || interviewer.user_id !== user.id) {
        throw new Error("Unauthorized");
      }

      const { data, error } = await supabase
        .from("availability_overrides")
        .insert({
          interviewer_id: interviewerId,
          ...input,
        })
        .select()
        .single();

      if (error) throw error;

      revalidatePath("/admin/settings/scheduling");
      return data;
    },
    { action: "addOverride" }
  );
}

export async function deleteOverride(overrideId: string) {
  return withErrorHandling(
    async () => {
      const user = await requireAuth();
      const supabase = createServiceClient();

      // Verify ownership
      const { data: override } = await supabase
        .from("availability_overrides")
        .select("id, interviewer:interviewers!interviewer_id(user_id)")
        .eq("id", overrideId)
        .single();

      if (!override || override.interviewer?.user_id !== user.id) {
        throw new Error("Unauthorized");
      }

      const result = await supabase
        .from("availability_overrides")
        .delete()
        .eq("id", overrideId);

      unwrapMutation(result);

      revalidatePath("/admin/settings/scheduling");
    },
    { action: "deleteOverride" }
  );
}
```

**Step 2: Commit**

```bash
git add src/app/(portal)/admin/settings/scheduling/actions.ts
git commit -m "feat(admin): add availability server actions

CRUD operations for interviewer availability patterns
and date overrides with proper authorization checks.

Co-Authored-By: Claude Opus 4.5 <noreply@anthropic.com>"
```

---

## Phase 7: Integration & Polish

### Task 7.1: Update Application Status Email

**Files:**
- Modify: `src/lib/email/templates/application-status.tsx`

**Step 1: Update to use internal booking link**

Replace the `interviewLink` usage to point to our internal booking page:

```typescript
// In the invite_sent section, change:
{interviewLink && (
  <Link href={interviewLink} style={styles.button}>
    Pick a Time That Works for You
  </Link>
)}

// To dynamically build the booking URL with applicationId:
{interviewLink && (
  <Link href={interviewLink} style={styles.button}>
    Pick a Time That Works for You
  </Link>
)}
```

The actual change is in the action that sends the email - it should now construct the URL as:
`${process.env.NEXT_PUBLIC_APP_URL}/book/interview?applicationId=${applicationId}`

**Step 2: Update the send interview invite action**

Modify: `src/app/(portal)/admin/applications/actions.ts`

In the `sendInterviewInvite` function, change the `interviewLink` from the Cal.com environment variable to our internal booking URL.

**Step 3: Commit**

```bash
git add src/lib/email/templates/application-status.tsx src/app/(portal)/admin/applications/actions.ts
git commit -m "feat(email): update interview invite to use internal booking

Replaces Cal.com link with our internal booking page URL
that includes applicationId for pre-filling candidate info.

Co-Authored-By: Claude Opus 4.5 <noreply@anthropic.com>"
```

---

### Task 7.2: Booking Cancellation Endpoint

**Files:**
- Create: `src/app/api/booking/[slug]/[bookingId]/cancel/route.ts`

**Step 1: Write the cancellation endpoint**

```typescript
import { NextRequest, NextResponse } from "next/server";

import { cancelCalendarEvent, getValidAccessToken, InterviewerWithTokens } from "@/lib/google/calendar";
import { getAuthenticatedUser } from "@/lib/api/auth";
import { createServiceClient } from "@/lib/supabase/server";
import { sendEmail } from "@/lib/email/client";
import { InterviewCancellationEmail } from "@/lib/email/templates/interview-cancellation";

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ slug: string; bookingId: string }> }
) {
  const { bookingId } = await params;
  const { user, error: authError } = await getAuthenticatedUser(request);

  // Allow both authenticated admins and unauthenticated candidates (with booking lookup)
  const supabase = createServiceClient();

  // Get the booking
  const { data: booking, error: bookingError } = await supabase
    .from("interview_bookings")
    .select(`
      *,
      interviewer:interviewers!interviewer_id(
        *,
        profile:profiles!user_id(name, email)
      ),
      application:applications!application_id(
        user_id,
        profile:profiles!user_id(name, email)
      )
    `)
    .eq("id", bookingId)
    .single();

  if (bookingError || !booking) {
    return NextResponse.json({ error: "Booking not found" }, { status: 404 });
  }

  if (booking.status !== "confirmed") {
    return NextResponse.json({ error: "Booking is not confirmed" }, { status: 400 });
  }

  // Determine who is cancelling
  let cancelledBy = "candidate";
  if (user) {
    const { data: profile } = await supabase
      .from("profiles")
      .select("role")
      .eq("id", user.id)
      .single();

    if (profile?.role === "admin" || profile?.role === "super_admin") {
      cancelledBy = user.id;
    }
  }

  // Cancel Google Calendar event
  if (booking.google_event_id && booking.interviewer?.google_access_token) {
    try {
      const accessToken = await getValidAccessToken(
        booking.interviewer as InterviewerWithTokens,
        async (tokens) => {
          await supabase
            .from("interviewers")
            .update({
              google_access_token: tokens.access_token,
              google_token_expires_at: tokens.expires_at.toISOString(),
            })
            .eq("id", booking.interviewer_id);
        }
      );

      await cancelCalendarEvent(
        accessToken,
        booking.interviewer.google_calendar_id,
        booking.google_event_id
      );
    } catch (error) {
      console.error("Failed to cancel calendar event:", error);
      // Continue - booking cancellation should still proceed
    }
  }

  // Update booking status
  const { error: updateError } = await supabase
    .from("interview_bookings")
    .update({
      status: "cancelled",
      cancelled_at: new Date().toISOString(),
      cancelled_by: cancelledBy,
    })
    .eq("id", bookingId);

  if (updateError) {
    return NextResponse.json({ error: "Failed to cancel booking" }, { status: 500 });
  }

  // Update application status back to invite_sent
  await supabase
    .from("applications")
    .update({
      status: "invite_sent",
      interview_scheduled_at: null,
    })
    .eq("id", booking.application_id);

  // Send cancellation emails
  const candidateEmail = booking.application?.profile?.email || booking.candidate_email;
  const candidateName = booking.application?.profile?.name || booking.candidate_name;

  if (candidateEmail) {
    await sendEmail({
      to: candidateEmail,
      subject: "Interview Cancelled - Waffles & House",
      react: InterviewCancellationEmail({
        candidateName,
        wasAt: new Date(booking.starts_at),
        timezone: booking.candidate_timezone,
        rebookUrl: `${process.env.NEXT_PUBLIC_APP_URL}/book/interview?applicationId=${booking.application_id}`,
      }),
      memberId: booking.application?.user_id,
      emailType: "interview_cancellation",
    });
  }

  // Notify interviewer
  if (booking.interviewer?.profile?.email) {
    await sendEmail({
      to: booking.interviewer.profile.email,
      subject: `Interview Cancelled: ${candidateName}`,
      react: InterviewCancellationEmail({
        candidateName,
        wasAt: new Date(booking.starts_at),
        timezone: "America/Los_Angeles",
        isInterviewerCopy: true,
      }),
      memberId: booking.interviewer.user_id,
      emailType: "interview_cancellation_notification",
    });
  }

  return NextResponse.json({ success: true });
}
```

**Step 2: Commit**

```bash
git add src/app/api/booking/[slug]/[bookingId]/cancel/route.ts
git commit -m "feat(api): add booking cancellation endpoint

Cancels calendar event, updates booking status, resets
application to invite_sent, and sends notification emails.

Co-Authored-By: Claude Opus 4.5 <noreply@anthropic.com>"
```

---

### Task 7.3: Interview Cancellation Email Template

**Files:**
- Create: `src/lib/email/templates/interview-cancellation.tsx`

**Step 1: Write the cancellation email**

```typescript
import { Link, Section, Text } from "@react-email/components";

import { format } from "date-fns";
import { toZonedTime } from "date-fns-tz";

import { BaseTemplate, styles } from "./base-template";

interface InterviewCancellationProps {
  candidateName: string;
  wasAt: Date;
  timezone: string;
  rebookUrl?: string;
  isInterviewerCopy?: boolean;
}

export function InterviewCancellationEmail({
  candidateName,
  wasAt,
  timezone,
  rebookUrl,
  isInterviewerCopy,
}: InterviewCancellationProps) {
  const localTime = toZonedTime(wasAt, timezone);
  const formattedDate = format(localTime, "EEEE, MMMM d 'at' h:mm a");

  if (isInterviewerCopy) {
    return (
      <BaseTemplate preview={`Interview with ${candidateName} cancelled`}>
        <Text style={styles.heading}>Interview Cancelled</Text>

        <Text style={styles.paragraph}>
          The interview with <strong>{candidateName}</strong> scheduled for {formattedDate} has been cancelled.
        </Text>

        <Text style={styles.paragraph}>
          The time slot is now free on your calendar.
        </Text>
      </BaseTemplate>
    );
  }

  return (
    <BaseTemplate preview="Your Waffles & House interview has been cancelled">
      <Text style={styles.heading}>Interview Cancelled</Text>

      <Text style={styles.paragraph}>Hi {candidateName},</Text>

      <Text style={styles.paragraph}>
        Your interview that was scheduled for <strong>{formattedDate}</strong> has been cancelled.
      </Text>

      {rebookUrl && (
        <>
          <Text style={styles.paragraph}>
            If you&apos;d like to reschedule, you can book a new time using the link below:
          </Text>

          <Link href={rebookUrl} style={styles.button}>
            Schedule New Interview
          </Link>
        </>
      )}

      <Text style={styles.paragraph}>
        If you have any questions, just reply to this email.
      </Text>
    </BaseTemplate>
  );
}
```

**Step 2: Commit**

```bash
git add src/lib/email/templates/interview-cancellation.tsx
git commit -m "feat(email): add interview cancellation template

Sent to both candidate and interviewer when an
interview is cancelled, with rebook link for candidates.

Co-Authored-By: Claude Opus 4.5 <noreply@anthropic.com>"
```

---

### Task 7.4: Add Cache Invalidation for Scheduling

**Files:**
- Modify: `src/lib/cache/invalidate.ts`

**Step 1: Add scheduling paths**

```typescript
// Add to the invalidate object:
adminScheduling: () => revalidatePath("/admin/settings/scheduling"),
```

**Step 2: Commit**

```bash
git add src/lib/cache/invalidate.ts
git commit -m "feat(cache): add scheduling path invalidation

Co-Authored-By: Claude Opus 4.5 <noreply@anthropic.com>"
```

---

### Task 7.5: Add Navigation Link

**Files:**
- Modify the admin navigation component to add link to scheduling settings

**Step 1: Find and update the admin nav**

Add a link to `/admin/settings/scheduling` in the admin settings navigation.

**Step 2: Commit**

```bash
git commit -m "feat(nav): add scheduling settings link

Co-Authored-By: Claude Opus 4.5 <noreply@anthropic.com>"
```

---

## Environment Variables Required

Add these to `.env.local` and Vercel:

```bash
# Google OAuth (for Calendar integration)
GOOGLE_CLIENT_ID=your-client-id
GOOGLE_CLIENT_SECRET=your-client-secret
NEXT_PUBLIC_GOOGLE_CLIENT_ID=your-client-id
```

---

## Testing Checklist

### Unit Tests
- [ ] Slot calculation with various availability patterns
- [ ] Round-robin interviewer selection
- [ ] Busy time conflict detection
- [ ] Override handling (blocks and additions)

### Integration Tests
- [ ] OAuth flow redirects correctly
- [ ] Slots API returns valid data
- [ ] Booking creation updates all tables
- [ ] Cancellation removes calendar event

### E2E Tests
- [ ] Public booking flow (select date → time → confirm)
- [ ] Admin availability management
- [ ] Email delivery (confirmation and cancellation)

---

## Deployment Checklist

1. [ ] Google Cloud project configured with Calendar API enabled
2. [ ] OAuth consent screen set up
3. [ ] Environment variables added to Vercel
4. [ ] Migration 00056 applied to production
5. [ ] At least one admin has connected Google Calendar
6. [ ] Test booking created and cancelled successfully
