import { type NextRequest, NextResponse } from "next/server";

import {
  sendDocumentReminders,
  sendOnboardingReminders,
  sendPaymentReminders,
  sendShiftReminders,
} from "@/lib/email/send-reminders";
import { logError } from "@/lib/errors/logger";
import { getCronRemindersEnabled } from "@/lib/settings/cron-reminders";

import { skipCronEmailsInPreview } from "../guard";

export async function GET(request: NextRequest) {
  const skip = skipCronEmailsInPreview("cron:reminders");
  if (skip) return skip;

  const authHeader = request.headers.get("authorization");
  const cronSecret = process.env.CRON_SECRET;

  if (!cronSecret) {
    logError("CRON_SECRET not configured", { action: "cron:reminders" });
    return NextResponse.json({ error: "Server misconfigured" }, { status: 500 });
  }

  if (authHeader !== `Bearer ${cronSecret}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const enabled = await getCronRemindersEnabled();
  if (!enabled) {
    return NextResponse.json({
      success: true,
      skipped: true,
      reason: "reminders_disabled",
      sent: { payments: 0, shifts: 0, documents: 0, onboarding: 0 },
    });
  }

  try {
    const isPaymentReminderDay = new Date().getDay() === 0;
    const [payments, shifts, documents, onboarding] = await Promise.all([
      isPaymentReminderDay ? sendPaymentReminders() : Promise.resolve({ sent: 0 }),
      sendShiftReminders(),
      sendDocumentReminders(),
      sendOnboardingReminders(),
    ]);

    return NextResponse.json({
      success: true,
      sent: {
        payments: payments.sent,
        shifts: shifts.sent,
        documents: documents.sent,
        onboarding: onboarding.sent,
      },
    });
  } catch (error) {
    logError(error, { action: "cron:reminders" });
    return NextResponse.json({ error: error instanceof Error ? error.message : "Unknown error" }, { status: 500 });
  }
}
