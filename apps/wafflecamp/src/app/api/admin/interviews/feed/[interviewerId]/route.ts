import { NextResponse } from "next/server";

import { ApiClientError } from "@playaos/api-client";

import { validateFeedToken } from "@/lib/calendar/feed-auth";
import { bookingToICalEvent } from "@/lib/calendar/feed-helpers";
import { generateICalFeed } from "@/lib/calendar/ical-event";
import { logError } from "@/lib/errors/logger";
import { getPlayaosCalendarFeed } from "@/lib/playaos/calendar-feed";
import { resolveBackend } from "@/lib/playaos/flag";
import { createServiceClient } from "@/lib/supabase/server";

export async function GET(request: Request, { params }: { params: Promise<{ interviewerId: string }> }) {
  const { interviewerId: rawInterviewerId } = await params;
  const interviewerId = rawInterviewerId.endsWith(".ics") ? rawInterviewerId.slice(0, -4) : rawInterviewerId;
  const url = new URL(request.url);
  const token = url.searchParams.get("token");

  if (resolveBackend("scheduling") === "playaos") {
    if (!token) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    try {
      const rows = await getPlayaosCalendarFeed(interviewerId, token);
      const events = rows.map((row) =>
        bookingToICalEvent({
          id: row.id,
          starts_at: row.startsAt,
          ends_at: row.endsAt,
          candidate_name: row.candidateName,
          candidate_email: row.candidateEmail,
          candidate_timezone: row.candidateTimezone,
          application_id: row.applicationId,
          interviewer_name: row.interviewerName,
        }),
      );
      return new NextResponse(generateICalFeed(events), {
        headers: {
          "Content-Type": "text/calendar; charset=utf-8",
          "Cache-Control": "no-cache, no-store, must-revalidate",
        },
      });
    } catch (error) {
      if (error instanceof ApiClientError) return NextResponse.json({ error: error.message }, { status: error.status });
      throw error;
    }
  }
  const auth = await validateFeedToken(token);
  if (!auth) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const supabase = createServiceClient();
  const currentYear = new Date().getFullYear();

  if (interviewerId === "all") {
    const { data: bookings, error } = await supabase
      .from("interview_bookings")
      .select(
        "id, starts_at, ends_at, candidate_name, candidate_email, candidate_timezone, application_id, interviewer:interviewers!interviewer_id(user_id)",
      )
      .eq("status", "confirmed")
      .gte("starts_at", `${currentYear}-01-01`)
      .lt("starts_at", `${currentYear + 1}-01-01`)
      .order("starts_at", { ascending: true });

    if (error) {
      logError(error, { action: "interviewFeed.allIcs" });
      return NextResponse.json({ error: "Failed to fetch bookings" }, { status: 500 });
    }

    const interviewerUserIds = [
      ...new Set(
        (bookings ?? []).map((b) => (b.interviewer as { user_id: string } | null)?.user_id).filter(Boolean) as string[],
      ),
    ];

    let interviewerNames: Record<string, string> = {};
    if (interviewerUserIds.length > 0) {
      const { data: profiles, error: profilesError } = await supabase
        .from("profiles")
        .select("id, name")
        .in("id", interviewerUserIds);

      if (profilesError) {
        logError(profilesError, { action: "interviewFeed.allIcs.profiles" });
      } else {
        interviewerNames = Object.fromEntries((profiles ?? []).map((p) => [p.id, p.name ?? ""]));
      }
    }

    const events = (bookings ?? []).map((booking) => {
      const interviewerUserId = (booking.interviewer as { user_id: string } | null)?.user_id;
      return bookingToICalEvent({
        ...booking,
        interviewer_name: interviewerUserId ? interviewerNames[interviewerUserId] : null,
      });
    });

    const ics = generateICalFeed(events);

    return new NextResponse(ics, {
      headers: {
        "Content-Type": "text/calendar; charset=utf-8",
        "Cache-Control": "no-cache, no-store, must-revalidate",
      },
    });
  }

  const { data: bookings, error } = await supabase
    .from("interview_bookings")
    .select("id, starts_at, ends_at, candidate_name, candidate_email, candidate_timezone, application_id")
    .eq("interviewer_id", interviewerId)
    .eq("status", "confirmed")
    .gte("starts_at", `${currentYear}-01-01`)
    .lt("starts_at", `${currentYear + 1}-01-01`)
    .order("starts_at", { ascending: true });

  if (error) {
    logError(error, { action: "interviewFeed.perInterviewer" });
    return NextResponse.json({ error: "Failed to fetch bookings" }, { status: 500 });
  }

  const events = (bookings ?? []).map(bookingToICalEvent);
  const ics = generateICalFeed(events);

  return new NextResponse(ics, {
    headers: {
      "Content-Type": "text/calendar; charset=utf-8",
      "Cache-Control": "no-cache, no-store, must-revalidate",
    },
  });
}
