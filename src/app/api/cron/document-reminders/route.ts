import { type NextRequest, NextResponse } from "next/server";

import { logError, logInfo, logWarning } from "@playa-os/portal-infra/errors/logger";
import { and, eq, isNotNull, lte, sql } from "drizzle-orm";

import { skipCronEmailsInPreview } from "@/app/api/cron/guard";
import { getAppUrl } from "@/lib/app-url";
import { db } from "@/lib/drizzle";
import { documentReminders, documentSignatures, documents, profiles } from "@/lib/drizzle/schema/schema";
import { sendEmail } from "@/lib/email/client";
import { DocumentReminderEmail } from "@/lib/email/templates/document-reminder";

type ReminderType = "7day" | "3day" | "1day" | "overdue";

function getReminderType(daysUntilDeadline: number): ReminderType {
  if (daysUntilDeadline <= 0) return "overdue";
  if (daysUntilDeadline <= 1) return "1day";
  if (daysUntilDeadline <= 3) return "3day";
  if (daysUntilDeadline <= 7) return "7day";
  return "7day";
}

/**
 * Document Reminder Cron — Scheduled Trigger
 * Runs daily to send deadline-based reminder emails for unsigned required documents.
 * Triggered via vercel.json cron schedule.
 */
export async function POST(request: NextRequest) {
  const authHeader = request.headers.get("authorization");
  const cronSecret = process.env.CRON_SECRET;

  if (!cronSecret) {
    logWarning("CRON_SECRET not configured", { action: "cron:document-reminders" });
    return NextResponse.json({ error: "Server misconfigured" }, { status: 500 });
  }

  if (authHeader !== `Bearer ${cronSecret}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const skip = skipCronEmailsInPreview("cron:document-reminders");
  if (skip) return skip;

  try {
    const now = new Date();

    // Find active required documents with deadlines within the next 7 days (or already overdue).
    // Use a SQL interval so the comparison is done in the DB timezone (UTC) consistently —
    // avoids any off-by-one that comes from converting a JS Date to a local ISO string.
    const activeDocuments = await db.query.documents.findMany({
      where: and(
        eq(documents.isActive, true),
        eq(documents.documentType, "required"),
        isNotNull(documents.deadline),
        lte(documents.deadline, sql`(NOW() + interval '7 days')::date`),
      ),
      with: {
        organization: true,
      },
    });

    if (activeDocuments.length === 0) {
      logInfo("Document reminders: no documents with upcoming deadlines", { action: "cron:document-reminders" });
      return NextResponse.json({ success: true, sent: 0 });
    }

    let sent = 0;

    for (const doc of activeDocuments) {
      const deadline = new Date(doc.deadline as string);
      const daysUntilDeadline = Math.ceil((deadline.getTime() - now.getTime()) / (1000 * 60 * 60 * 24));
      const reminderType = getReminderType(daysUntilDeadline);

      // Get all active members for this org (member or admin role, active status)
      const orgProfiles = await db.query.profiles.findMany({
        where: and(eq(profiles.orgId, doc.orgId), eq(profiles.status, "active")),
        columns: {
          id: true,
          email: true,
          firstName: true,
        },
      });

      // Batch-load all signatures and reminders for this document to avoid N+1 queries
      const [existingSignatures, existingReminders] = await Promise.all([
        db.query.documentSignatures.findMany({
          where: eq(documentSignatures.documentId, doc.id),
          columns: { userId: true },
        }),
        db.query.documentReminders.findMany({
          where: and(eq(documentReminders.documentId, doc.id), eq(documentReminders.reminderType, reminderType)),
          columns: { userId: true },
        }),
      ]);
      const signedUserIds = new Set(existingSignatures.map((s) => s.userId));
      const remindedUserIds = new Set(existingReminders.map((r) => r.userId));

      for (const profile of orgProfiles) {
        try {
          if (signedUserIds.has(profile.id)) continue;
          if (remindedUserIds.has(profile.id)) continue;

          // Build sign URL — portal member documents page
          const appUrl = getAppUrl();
          const org = doc.organization;
          const portalBase = org?.slug ? `https://${org.slug}.${new URL(appUrl).host}` : appUrl;
          const signUrl = `${portalBase}/member/documents`;

          // Send the reminder email
          const result = await sendEmail({
            to: profile.email,
            subject: `Document signature required: ${doc.name}`,
            react: DocumentReminderEmail({
              firstName: profile.firstName,
              documentName: doc.name,
              deadline: deadline.toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" }),
              signUrl,
              reminderType,
            }),
            memberId: profile.id,
            emailType: "document_reminder",
            orgId: doc.orgId,
          });

          if (!result.success) {
            logError(new Error(result.error ?? "Email send failed"), {
              action: "cron:document-reminders.send",
              extra: { documentId: doc.id, userId: profile.id, reminderType },
            });
            continue;
          }

          // Record the reminder
          await db.insert(documentReminders).values({
            documentId: doc.id,
            userId: profile.id,
            orgId: doc.orgId,
            reminderType,
          });

          sent++;
        } catch (err) {
          logError(err, {
            action: "cron:document-reminders.process",
            extra: { documentId: doc.id, userId: profile.id },
          });
        }
      }
    }

    logInfo(`Document reminders: sent ${sent} reminder(s)`, {
      action: "cron:document-reminders",
      extra: { sent, documentsChecked: activeDocuments.length },
    });

    return NextResponse.json({ success: true, sent });
  } catch (error) {
    logError(error, { action: "cron:document-reminders" });
    return NextResponse.json({ error: error instanceof Error ? error.message : "Unknown error" }, { status: 500 });
  }
}
