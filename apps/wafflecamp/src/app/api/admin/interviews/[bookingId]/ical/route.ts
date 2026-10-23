import { type NextRequest, NextResponse } from "next/server";

import { ApiClientError } from "@playaos/api-client";
import { z } from "zod";

import { APP_CONFIG } from "@/config/app-config";
import { getAuthenticatedUser } from "@/lib/api/auth";
import { generateICalEvent } from "@/lib/calendar/ical-event";
import { authenticatePlayaosApi } from "@/lib/playaos/api-request";
import { globalBackend } from "@/lib/playaos/flag";
import { ADMIN_LEVEL_ROLES, hasProfileRole } from "@/lib/queries";
import { createServiceClient } from "@/lib/supabase/server";

export async function GET(request: NextRequest, { params }: { params: Promise<{ bookingId: string }> }) {
  if (globalBackend() === "playaos") {
    const auth = await authenticatePlayaosApi(request, true, true);
    if (auth instanceof Response) return auth;
    const { bookingId } = await params;
    if (!z.string().uuid().safeParse(bookingId).success)
      return NextResponse.json({ error: "Invalid booking ID" }, { status: 400 });
    try {
      const booking = await auth.domains.scheduling.booking(bookingId);
      const description = [
        `Applicant: ${booking.candidateName}`,
        `Email: ${booking.candidateEmail}`,
        booking.timezone ? `Timezone: ${booking.timezone}` : null,
        `Application: ${APP_CONFIG.url}/admin/applications/${booking.applicationId}`,
      ]
        .filter(Boolean)
        .join("\n");
      const ics = generateICalEvent({
        uid: booking.id,
        summary: `Interview: ${booking.candidateName}`,
        description,
        startUtc: new Date(booking.startsAt),
        endUtc: new Date(booking.endsAt),
      });
      const safeName =
        booking.candidateName
          .replace(/[^a-zA-Z0-9\s-]/g, "")
          .replace(/\s+/g, "-")
          .toLowerCase() || "interview";
      return new NextResponse(ics, {
        headers: {
          "Content-Type": "text/calendar; charset=utf-8",
          "Content-Disposition": `attachment; filename="${safeName}.ics"`,
        },
      });
    } catch (error) {
      if (error instanceof ApiClientError) return NextResponse.json({ error: error.message }, { status: error.status });
      return NextResponse.json({ error: "Failed to fetch booking" }, { status: 500 });
    }
  }
  // Require admin auth
  const { user, error: authError } = await getAuthenticatedUser(request);
  if (authError || !user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { bookingId } = await params;
  const supabase = createServiceClient();

  // Verify user is admin
  const isAdmin = await hasProfileRole(supabase, user.id, ADMIN_LEVEL_ROLES);
  if (!isAdmin) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const { data: booking, error } = await supabase
    .from("interview_bookings")
    .select("id, starts_at, ends_at, candidate_name, candidate_email, candidate_timezone, application_id")
    .eq("id", bookingId)
    .single();

  if (error || !booking) {
    return NextResponse.json({ error: "Booking not found" }, { status: 404 });
  }

  const applicationUrl = `${APP_CONFIG.url}/admin/applications/${booking.application_id}`;
  const description = [
    `Applicant: ${booking.candidate_name}`,
    `Email: ${booking.candidate_email}`,
    booking.candidate_timezone ? `Timezone: ${booking.candidate_timezone}` : null,
    `Application: ${applicationUrl}`,
  ]
    .filter(Boolean)
    .join("\n");

  const ics = generateICalEvent({
    uid: booking.id,
    summary: `Interview: ${booking.candidate_name}`,
    description,
    startUtc: new Date(booking.starts_at),
    endUtc: new Date(booking.ends_at),
  });

  // Sanitize filename to safe characters only
  const safeName =
    booking.candidate_name
      .replace(/[^a-zA-Z0-9\s-]/g, "")
      .replace(/\s+/g, "-")
      .toLowerCase() || "interview";

  return new NextResponse(ics, {
    headers: {
      "Content-Type": "text/calendar; charset=utf-8",
      "Content-Disposition": `attachment; filename="${safeName}.ics"`,
    },
  });
}
