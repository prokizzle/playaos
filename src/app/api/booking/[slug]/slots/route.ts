import { type NextRequest, NextResponse } from "next/server";

import { getFreeBusy } from "@playa-os/portal-data/google/calendar";
import { getValidGoogleAccessToken, hasGoogleTokens } from "@playa-os/portal-data/google/tokens";
import { logError } from "@playa-os/portal-infra/errors/logger";
import { addDays } from "date-fns";
import { and, eq, gte, lte } from "drizzle-orm";

import { getDefaultOrgId } from "@/lib/auth/clerk";
import { db } from "@/lib/drizzle";
import {
  availabilityOverrides,
  bookingLinks,
  interviewBookings,
  interviewerAvailability,
  interviewers,
} from "@/lib/drizzle/schema/schema";
import { type AvailabilityOverride, formatSlotsForTimezone, generateSlots } from "@/lib/scheduling/slots";

export async function GET(request: NextRequest, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const timezone = request.nextUrl.searchParams.get("timezone") || "America/Los_Angeles";

  const orgId = await getDefaultOrgId();

  // Get booking link configuration
  const bookingLink = await db.query.bookingLinks.findFirst({
    where: and(eq(bookingLinks.slug, slug), eq(bookingLinks.isActive, true), eq(bookingLinks.orgId, orgId)),
  });

  if (!bookingLink) {
    return NextResponse.json({ error: "Booking link not found" }, { status: 404 });
  }

  // Get all active interviewers using explicit queries to avoid `with:` recursion issue
  let activeInterviewersList: (typeof interviewers.$inferSelect)[];
  try {
    activeInterviewersList = await db.query.interviewers.findMany({
      where: and(eq(interviewers.isActive, true), eq(interviewers.orgId, orgId)),
    });
  } catch (err) {
    logError(err, { action: "getBookingSlots.fetchInterviewers" });
    return NextResponse.json({ error: "Failed to fetch availability" }, { status: 500 });
  }

  if (!activeInterviewersList || activeInterviewersList.length === 0) {
    return NextResponse.json({ slots: [] });
  }

  // Fetch availability and overrides for all active interviewers separately
  const _interviewerIds = activeInterviewersList.map((i) => i.id);

  const [availabilities, overridesList] = await Promise.all([
    db.query.interviewerAvailability.findMany({
      where: and(eq(interviewerAvailability.orgId, orgId)),
      columns: { interviewerId: true, dayOfWeek: true, startTime: true, endTime: true, timezone: true },
    }),
    db.query.availabilityOverrides.findMany({
      where: and(eq(availabilityOverrides.orgId, orgId)),
      columns: { interviewerId: true, overrideDate: true, overrideType: true, startTime: true, endTime: true },
    }),
  ]);

  // Build maps keyed by interviewerId
  const availabilityMap = new Map<string, (typeof availabilities)[number][]>();
  for (const a of availabilities) {
    const list = availabilityMap.get(a.interviewerId) ?? [];
    list.push(a);
    availabilityMap.set(a.interviewerId, list);
  }

  const overridesMap = new Map<string, (typeof overridesList)[number][]>();
  for (const o of overridesList) {
    const list = overridesMap.get(o.interviewerId) ?? [];
    list.push(o);
    overridesMap.set(o.interviewerId, list);
  }

  // Get existing bookings for conflict checking
  const now = new Date();
  const maxDate = addDays(now, bookingLink.maxDaysAhead);

  const existingBookings = await db.query.interviewBookings.findMany({
    columns: { interviewerId: true, startsAt: true, endsAt: true },
    where: and(
      eq(interviewBookings.status, "confirmed"),
      eq(interviewBookings.orgId, orgId),
      gte(interviewBookings.startsAt, now.toISOString()),
      lte(interviewBookings.startsAt, maxDate.toISOString()),
    ),
  });

  // Generate slots for each interviewer
  const allSlots = [];

  for (const interviewer of activeInterviewersList) {
    // Skip if no calendar ID configured
    if (!interviewer.googleCalendarId) {
      continue;
    }

    // Skip if no Google tokens
    const hasTokens = await hasGoogleTokens(interviewer.userId);
    if (!hasTokens) {
      continue;
    }

    // Get this interviewer's availability patterns
    const interviewerAvailabilities = availabilityMap.get(interviewer.id) ?? [];

    // Skip if no availability patterns
    if (!interviewerAvailabilities.length) {
      continue;
    }

    try {
      // Get fresh access token (auto-refreshes if expired)
      const accessToken = await getValidGoogleAccessToken(interviewer.userId);

      // Query Google Calendar for busy times
      const busySlots = await getFreeBusy(accessToken, interviewer.googleCalendarId, now, maxDate);

      // Filter existing bookings for this interviewer
      const interviewerBookings = existingBookings
        .filter((b) => b.interviewerId === interviewer.id)
        .map((b) => ({ starts_at: b.startsAt, ends_at: b.endsAt }));

      // Convert Drizzle camelCase availability to snake_case for the scheduling library
      const availabilityPatterns = interviewerAvailabilities.map((a) => ({
        day_of_week: a.dayOfWeek,
        start_time: a.startTime,
        end_time: a.endTime,
        timezone: a.timezone,
      }));

      // Get this interviewer's overrides and convert to typed format
      const interviewerOverrides = overridesMap.get(interviewer.id) ?? [];
      const typedOverrides: AvailabilityOverride[] = interviewerOverrides
        .filter(
          (
            o,
          ): o is {
            interviewerId: string;
            overrideDate: string;
            overrideType: "block" | "available";
            startTime: string | null;
            endTime: string | null;
          } => o.overrideType === "block" || o.overrideType === "available",
        )
        .map((o) => ({
          override_date: o.overrideDate,
          override_type: o.overrideType,
          start_time: o.startTime,
          end_time: o.endTime,
        }));

      // Generate available slots
      const slots = generateSlots(
        interviewer.id,
        availabilityPatterns,
        typedOverrides,
        busySlots,
        interviewerBookings,
        {
          duration_minutes: bookingLink.durationMinutes,
          buffer_before_minutes: bookingLink.bufferBeforeMinutes,
          buffer_after_minutes: bookingLink.bufferAfterMinutes,
          min_notice_hours: bookingLink.minNoticeHours,
          max_days_ahead: bookingLink.maxDaysAhead,
        },
        timezone,
      );

      allSlots.push(...slots);
    } catch (error) {
      logError(error, { action: "getBookingSlots.interviewerSlots", extra: { interviewerId: interviewer.id } });
      // Continue with other interviewers
    }
  }

  // Sort by start time and deduplicate
  const uniqueSlots = Array.from(
    new Map(allSlots.map((s) => [`${s.start.toISOString()}-${s.interviewerId}`, s])).values(),
  ).sort((a, b) => a.start.getTime() - b.start.getTime());

  // Format for response
  const formattedSlots = formatSlotsForTimezone(uniqueSlots, timezone);

  return NextResponse.json({
    slots: formattedSlots,
    bookingLink: {
      title: bookingLink.title,
      description: bookingLink.description,
      duration_minutes: bookingLink.durationMinutes,
    },
  });
}
