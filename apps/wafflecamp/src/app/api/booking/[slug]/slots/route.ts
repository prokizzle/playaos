import { type NextRequest, NextResponse } from "next/server";

import { addDays } from "date-fns";

import { logError } from "@/lib/errors/logger";
import { getFreeBusy } from "@/lib/google/calendar";
import { getValidGoogleAccessToken, hasGoogleTokens } from "@/lib/google/tokens";
import { resolveBackend } from "@/lib/playaos/flag";
import { type AvailabilityOverride, formatSlotsForTimezone, generateSlots } from "@/lib/scheduling/slots";
import { createServiceClient } from "@/lib/supabase/server";

export async function GET(request: NextRequest, { params }: { params: Promise<{ slug: string }> }) {
  if (resolveBackend("applications") === "playaos") {
    return NextResponse.json(
      { error: "This booking link has been replaced. Please request a new interview invitation." },
      { status: 410 },
    );
  }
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
    logError(interviewersError, { action: "getBookingSlots.fetchInterviewers" });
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
    // Skip if no calendar ID configured
    if (!interviewer.google_calendar_id) {
      continue;
    }

    // Skip if no Google tokens
    const hasTokens = await hasGoogleTokens(supabase, interviewer.user_id);
    if (!hasTokens) {
      continue;
    }

    // Skip if no availability patterns
    if (!interviewer.interviewer_availability?.length) {
      continue;
    }

    try {
      // Get fresh access token (auto-refreshes if expired)
      const accessToken = await getValidGoogleAccessToken(supabase, interviewer.user_id);

      // Query Google Calendar for busy times
      const busySlots = await getFreeBusy(accessToken, interviewer.google_calendar_id, now, maxDate);

      // Filter existing bookings for this interviewer
      const interviewerBookings = (existingBookings || [])
        .filter((b) => b.interviewer_id === interviewer.id)
        .map((b) => ({ starts_at: b.starts_at, ends_at: b.ends_at }));

      // Convert and filter overrides to typed format
      const typedOverrides: AvailabilityOverride[] = (interviewer.availability_overrides || []).filter(
        (
          o,
        ): o is {
          override_date: string;
          override_type: "block" | "available";
          start_time: string | null;
          end_time: string | null;
        } => o.override_type === "block" || o.override_type === "available",
      );

      // Generate available slots
      const slots = generateSlots(
        interviewer.id,
        interviewer.interviewer_availability,
        typedOverrides,
        busySlots,
        interviewerBookings,
        {
          duration_minutes: bookingLink.duration_minutes,
          buffer_before_minutes: bookingLink.buffer_before_minutes,
          buffer_after_minutes: bookingLink.buffer_after_minutes,
          min_notice_hours: bookingLink.min_notice_hours,
          max_days_ahead: bookingLink.max_days_ahead,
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
      duration_minutes: bookingLink.duration_minutes,
    },
  });
}
