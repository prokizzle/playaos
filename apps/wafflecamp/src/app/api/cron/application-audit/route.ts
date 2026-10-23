import { type NextRequest, NextResponse } from "next/server";

import { getAppUrl } from "@/lib/app-url";
import { sendEmail } from "@/lib/email/client";
import { BroadcastEmail } from "@/lib/email/templates/broadcast";
import { logError, logWarning } from "@/lib/errors/logger";
import { createServiceClient } from "@/lib/supabase/server";

import { skipCronEmailsInPreview, skipCronForPlayaosBackend } from "../guard";

/**
 * Application Status Audit Cron
 * Detects applications stuck in 'interview_scheduled' with no confirmed
 * future booking. Sends an admin digest email listing affected applicants.
 *
 * Vercel cron config (in vercel.json):
 * { "path": "/api/cron/application-audit", "schedule": "0 4 * * *" }
 */
export async function GET(request: NextRequest) {
  const skip = skipCronEmailsInPreview("cron:application-audit");
  if (skip) return skip;

  const authHeader = request.headers.get("authorization");
  const cronSecret = process.env.CRON_SECRET?.trim();

  if (!cronSecret) {
    logError("CRON_SECRET not configured", { action: "cron:application-audit" });
    return NextResponse.json({ error: "Server misconfigured" }, { status: 500 });
  }

  if (authHeader !== `Bearer ${cronSecret}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const backendSkip = skipCronForPlayaosBackend("cron:application-audit");
  if (backendSkip) return backendSkip;

  try {
    const supabase = createServiceClient();
    const now = new Date().toISOString();

    // Find applications stuck in 'interview_scheduled'
    const { data: scheduledApps, error: appError } = await supabase
      .from("applications")
      .select("id, user_id, profiles!applications_user_id_fkey(first_name, last_name, email)")
      .eq("status", "interview_scheduled");

    if (appError) throw appError;
    if (!scheduledApps || scheduledApps.length === 0) {
      return NextResponse.json({ success: true, desyncCount: 0, emailSent: false });
    }

    // Find which of these have a confirmed future booking
    const appIds = scheduledApps.map((a) => a.id);
    const { data: validBookings, error: bookingError } = await supabase
      .from("interview_bookings")
      .select("application_id")
      .in("application_id", appIds)
      .eq("status", "confirmed")
      .gt("starts_at", now);

    if (bookingError) throw bookingError;

    const bookedAppIds = new Set((validBookings ?? []).map((b) => b.application_id));
    const desyncApps = scheduledApps.filter((a) => !bookedAppIds.has(a.id));

    if (desyncApps.length === 0) {
      return NextResponse.json({ success: true, desyncCount: 0, emailSent: false });
    }

    logWarning(`Application audit: ${desyncApps.length} desync'd applications found`, {
      action: "cron:application-audit",
    });

    // Build digest email body
    const appUrl = getAppUrl();
    const lines = desyncApps.map((app) => {
      const profile = app.profiles as unknown as { first_name: string; last_name: string; email: string } | null;
      const name = profile ? `${profile.first_name} ${profile.last_name}`.trim() : "Unknown";
      const email = profile?.email ?? "no email";
      return `- ${name} (${email}) — ${appUrl}/admin/applications/${app.id}`;
    });

    const body = [
      `Found ${desyncApps.length} application(s) with status "interview_scheduled" but no confirmed future booking.`,
      "",
      "These applicants may be stuck in the pipeline due to a cancelled or expired interview booking.",
      "",
      ...lines,
      "",
      "Review each application and either re-send the interview invite or update the status manually.",
    ].join("\n");

    // Send to all admins
    const { data: admins, error: adminError } = await supabase
      .from("profiles")
      .select("first_name, email")
      .eq("role", "admin");

    if (adminError) throw adminError;

    if (admins && admins.length > 0) {
      const results = await Promise.allSettled(
        admins.map((admin) =>
          sendEmail({
            to: admin.email,
            subject: `Application Audit: ${desyncApps.length} stuck application(s)`,
            react: BroadcastEmail({
              firstName: admin.first_name ?? "Admin",
              subject: "Application Status Audit",
              body,
            }),
            emailType: "broadcast",
          }),
        ),
      );

      // Log any email failures
      results.forEach((result, index) => {
        if (result.status === "rejected") {
          logError(result.reason, {
            action: "cron:application-audit.sendEmail",
            extra: { adminEmail: admins[index]?.email },
          });
        }
      });
    }

    return NextResponse.json({
      success: true,
      desyncCount: desyncApps.length,
      emailSent: admins && admins.length > 0,
    });
  } catch (error) {
    logError(error, { action: "cron:application-audit" });
    return NextResponse.json({ error: error instanceof Error ? error.message : "Unknown error" }, { status: 500 });
  }
}
