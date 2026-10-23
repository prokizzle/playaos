import { type NextRequest, NextResponse } from "next/server";

import {
  sendAttendanceNudgeReminders,
  sendDocumentReminders,
  sendLogisticsUndecidedReminders,
  sendOnboardingReminders,
  sendPaymentReminders,
  sendPhotoAvatarReminders,
  sendPhotoFullsizeReminders,
} from "@/lib/email/send-reminders";
import { logError } from "@/lib/errors/logger";
import { getReminderSettings } from "@/lib/settings/reminder-settings";

import { skipCronEmailsInPreview, skipCronForPlayaosBackend } from "../guard";

export async function GET(request: NextRequest) {
  const skip = skipCronEmailsInPreview("cron:reminders");
  if (skip) return skip;

  const authHeader = request.headers.get("authorization");
  const cronSecret = process.env.CRON_SECRET?.trim();

  if (!cronSecret) {
    logError("CRON_SECRET not configured", { action: "cron:reminders" });
    return NextResponse.json({ error: "Server misconfigured" }, { status: 500 });
  }

  if (authHeader !== `Bearer ${cronSecret}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const backendSkip = skipCronForPlayaosBackend("cron:reminders");
  if (backendSkip) return backendSkip;

  const enabled = await getReminderSettings();

  if (enabled.size === 0) {
    return NextResponse.json({
      success: true,
      skipped: true,
      reason: "reminders_disabled",
      sent: {
        payments: 0,
        onboarding: 0,
        documents: 0,
        logistics_undecided: 0,
        photo_avatar: 0,
        photo_fullsize: 0,
        attendance_nudge: 0,
      },
    });
  }

  // Use allSettled so one failing reminder type doesn't abort the others.
  const results = await Promise.allSettled([
    enabled.has("payment") ? sendPaymentReminders() : Promise.resolve({ sent: 0 }),
    enabled.has("onboarding") ? sendOnboardingReminders() : Promise.resolve({ sent: 0 }),
    enabled.has("documents") ? sendDocumentReminders() : Promise.resolve({ sent: 0 }),
    enabled.has("logistics_undecided") ? sendLogisticsUndecidedReminders() : Promise.resolve({ sent: 0 }),
    enabled.has("photo_avatar") ? sendPhotoAvatarReminders() : Promise.resolve({ sent: 0 }),
    enabled.has("photo_fullsize") ? sendPhotoFullsizeReminders() : Promise.resolve({ sent: 0 }),
    enabled.has("attendance_nudge") ? sendAttendanceNudgeReminders() : Promise.resolve({ sent: 0 }),
  ]);

  const labels = [
    "payment",
    "onboarding",
    "documents",
    "logistics_undecided",
    "photo_avatar",
    "photo_fullsize",
    "attendance_nudge",
  ] as const;
  const sent = {
    payments: 0,
    onboarding: 0,
    documents: 0,
    logistics_undecided: 0,
    photo_avatar: 0,
    photo_fullsize: 0,
    attendance_nudge: 0,
  };
  const failures: { type: string; error: string }[] = [];

  results.forEach((result, idx) => {
    const label = labels[idx];
    if (result.status === "fulfilled") {
      if (label === "payment") sent.payments = result.value.sent;
      else if (label === "onboarding") sent.onboarding = result.value.sent;
      else if (label === "documents") sent.documents = result.value.sent;
      else if (label === "logistics_undecided") sent.logistics_undecided = result.value.sent;
      else if (label === "photo_avatar") sent.photo_avatar = result.value.sent;
      else if (label === "photo_fullsize") sent.photo_fullsize = result.value.sent;
      else if (label === "attendance_nudge") sent.attendance_nudge = result.value.sent;
    } else {
      const errMsg = result.reason instanceof Error ? result.reason.message : String(result.reason);
      logError(result.reason, { action: "cron:reminders", extra: { reminderType: label } });
      failures.push({ type: label, error: errMsg });
    }
  });

  return NextResponse.json({
    success: failures.length === 0,
    sent,
    ...(failures.length > 0 && { failures }),
  });
}
