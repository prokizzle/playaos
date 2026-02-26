import { getAppUrl } from "@/lib/app-url";
import { logError } from "@/lib/errors/logger";
import { fetchAllMemberReadiness } from "@/lib/gates/bulk";
import { pushNoop, sendPush } from "@/lib/notifications/push";
import { getEmailSendProps } from "@/lib/storyblok/email-content";
import { createClient } from "@/lib/supabase/server";

import { sendEmail } from "./client";
import { DocumentReminderEmail } from "./templates/document-reminder";
import { OnboardingReminderEmail } from "./templates/onboarding-reminder";
import { PaymentReminderEmail } from "./templates/payment-reminder";

export async function sendPaymentReminders() {
  const supabase = await createClient();
  const baseUrl = getAppUrl();
  const paymentUrl = `${baseUrl}/member/pay-dues`;

  // Get profiles with unpaid balances using the payment status view
  const { data: profiles, error: profilesError } = await supabase
    .from("user_payment_status")
    .select("user_id, name, email, amount_owed, amount_paid")
    .in("status", ["approved", "active"])
    .in("payment_status", ["unpaid", "partial"]);

  if (profilesError) throw profilesError;
  if (!profiles?.length) return { sent: 0 };

  let sent = 0;

  for (const profile of profiles) {
    // Skip profiles missing required fields
    if (!profile.email || !profile.name || !profile.user_id) continue;

    const balance = (profile.amount_owed || 0) - (profile.amount_paid || 0);
    if (balance <= 0) continue;

    const firstName = profile.name.split(" ")[0];
    const amountOwedStr = balance.toFixed(2);
    const dueDate = "ASAP";
    const { subject, baseContent, templateContent } = await getEmailSendProps(
      "payment_reminder",
      { firstName, amountOwed: amountOwedStr, dueDate, paymentUrl },
      { defaultSubject: `Payment Reminder: $${amountOwedStr} due` },
    );
    const result = await sendEmail({
      to: profile.email,
      subject,
      react: PaymentReminderEmail({
        firstName,
        amountOwed: balance,
        dueDate,
        paymentUrl,
        content: templateContent,
        baseContent,
      }),
      memberId: profile.user_id,
      emailType: "payment_reminder",
    });

    if (result.success) {
      sent++;
      sendPush({
        userIds: [profile.user_id],
        title: "Payment Reminder",
        body: `You have $${balance.toFixed(2)} due`,
        category: "payment_reminder",
        data: { type: "payment", amount: balance.toFixed(2), paymentUrl },
      }).catch(pushNoop);
    }
  }

  return { sent };
}

/** Push-only reminders for shifts tomorrow (no email). On playa most members lack internet; local push on mobile is the reliable channel. */
export async function sendShiftReminders() {
  const supabase = await createClient();

  // Get shifts for tomorrow
  const tomorrow = new Date();
  tomorrow.setDate(tomorrow.getDate() + 1);
  const tomorrowStr = tomorrow.toISOString().split("T")[0];

  const { data: signups, error: signupsError } = await supabase
    .from("shift_signups")
    .select(
      `
      id,
      profile:profiles!shift_signups_user_id_fkey(id),
      shift:shifts(
        shift_date,
        start_time,
        end_time,
        shift_type:shift_types(name)
      )
    `,
    )
    .eq("shift.shift_date", tomorrowStr)
    .in("status", ["signed_up", "confirmed"]);

  if (signupsError) throw signupsError;
  if (!signups?.length) return { sent: 0 };

  let sent = 0;

  for (const signup of signups) {
    const profile = signup.profile as { id: string } | null;
    const shift = signup.shift as {
      shift_date: string;
      start_time: string;
      end_time: string;
      shift_type: { name: string } | null;
    } | null;

    if (!profile?.id || !shift) continue;

    sendPush({
      userIds: [profile.id],
      title: "Shift Tomorrow",
      body: `${shift.shift_type?.name || "Your shift"} is tomorrow at ${shift.start_time?.slice(0, 5) || "TBD"}`,
      category: "shift_reminder",
      data: { type: "shift", shiftDate: shift.shift_date, shiftType: shift.shift_type?.name || "Shift" },
    }).catch(pushNoop);
    sent++;
  }

  return { sent };
}

/** Members with incomplete gates (readiness < 100). Sends email + push with category onboarding_reminder. */
export async function sendOnboardingReminders() {
  const members = await fetchAllMemberReadiness();
  const incomplete = members.filter((m) => m.readinessPercent < 100);
  if (!incomplete.length) return { sent: 0 };

  const baseUrl = getAppUrl();
  let sent = 0;
  for (const member of incomplete) {
    if (!member.email) continue;

    const pendingItems: Array<{ title: string; description: string; actionUrl?: string; actionLabel?: string }> = [];
    for (const gate of [
      member.gateResults.active,
      member.gateResults.profile,
      member.gateResults.shift,
      member.gateResults.shelter,
      member.gateResults.admin,
    ]) {
      for (const req of gate.requirements) {
        if (req.status !== "complete") {
          pendingItems.push({
            title: req.label,
            description: `Please complete: ${req.label}`,
            actionUrl: req.actionUrl,
            actionLabel: req.actionLabel,
          });
        }
      }
    }
    if (!pendingItems.length) continue;

    const firstName = member.name?.split(" ")[0] ?? "there";
    const { subject, baseContent, templateContent } = await getEmailSendProps(
      "onboarding_reminder",
      { firstName },
      { defaultSubject: "Quick reminder: complete your onboarding" },
    );
    const result = await sendEmail({
      to: member.email,
      subject,
      react: OnboardingReminderEmail({
        firstName,
        pendingItems,
        daysSinceApproval: 0,
        content: templateContent,
        baseContent,
      }),
      memberId: member.id,
      emailType: "onboarding_reminder",
    });

    if (result.success) {
      sent++;
      sendPush({
        userIds: [member.id],
        title: "Onboarding reminder",
        body: `You have ${pendingItems.length} item${pendingItems.length === 1 ? "" : "s"} left to complete`,
        category: "onboarding_reminder",
        data: { type: "onboarding", actionUrl: `${baseUrl}/member` },
      }).catch(pushNoop);
    }
  }
  return { sent };
}

export async function sendDocumentReminders() {
  const supabase = await createClient();
  const baseUrl = getAppUrl();
  const today = new Date();
  const year = today.getFullYear();

  // Get documents with deadlines
  const { data: documents, error: docsError } = await supabase
    .from("documents")
    .select("id, name, deadline")
    .eq("document_type", "required")
    .eq("is_active", true)
    .eq("year", year)
    .not("deadline", "is", null);

  if (docsError) throw docsError;
  if (!documents?.length) return { sent: 0 };

  let sent = 0;

  for (const doc of documents) {
    if (!doc.deadline) continue;
    const deadline = new Date(doc.deadline);
    const daysUntil = Math.ceil((deadline.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));

    // Determine reminder type
    let reminderType: "initial" | "7day" | "3day" | "1day" | "overdue" | null = null;
    if (daysUntil < 0) reminderType = "overdue";
    else if (daysUntil === 1) reminderType = "1day";
    else if (daysUntil === 3) reminderType = "3day";
    else if (daysUntil === 7) reminderType = "7day";

    if (!reminderType) continue;

    // Get profiles who haven't signed
    const { data: unsignedProfiles, error: profilesErr } = await supabase
      .from("profiles")
      .select(
        `
        id,
        name,
        email,
        document_signatures!left(document_id)
      `,
      )
      .eq("status", "active");

    if (profilesErr) throw profilesErr;

    const profilesToRemind = (unsignedProfiles || []).filter(
      (p) => !((p.document_signatures as { document_id: string }[] | null) || []).some((s) => s.document_id === doc.id),
    );

    for (const profile of profilesToRemind) {
      // Skip profiles missing required fields
      if (!profile.email || !profile.name) continue;

      // Check if already sent this reminder type (.single() returns error for 0 rows, so use maybeSingle)
      const { data: existingReminder, error: dedupError } = await supabase
        .from("document_reminders")
        .select("id")
        .eq("document_id", doc.id)
        .eq("user_id", profile.id)
        .eq("reminder_type", reminderType)
        .maybeSingle();

      if (dedupError) throw dedupError;
      if (existingReminder) continue;

      const firstName = profile.name.split(" ")[0];
      const documentName = doc.name;
      const deadlineStr = deadline.toLocaleDateString();
      const signUrl = `${baseUrl}/member/documents`;
      const templateId = reminderType === "overdue" ? "document_reminder_overdue" : "document_reminder_initial";
      const { subject, baseContent, templateContent } = await getEmailSendProps(
        templateId,
        { firstName, documentName, deadline: deadlineStr, signUrl },
        { defaultSubject: `Action Required: Sign ${doc.name}` },
      );
      const result = await sendEmail({
        to: profile.email,
        subject,
        react: DocumentReminderEmail({
          firstName,
          documentName,
          deadline: deadlineStr,
          signUrl,
          reminderType,
          content: templateContent,
          baseContent,
        }),
        memberId: profile.id,
        emailType: "document_reminder",
      });

      if (result.success) {
        sent++;

        sendPush({
          userIds: [profile.id],
          title: "Document Signature Required",
          body: `Please sign ${doc.name}`,
          category: "document_reminder",
          data: { type: "document", documentId: doc.id, signUrl: `${baseUrl}/member/documents` },
        }).catch(pushNoop);

        // Record the reminder so we don't re-send
        const { error: insertError } = await supabase.from("document_reminders").insert({
          document_id: doc.id,
          user_id: profile.id,
          reminder_type: reminderType,
        });
        if (insertError) {
          logError(insertError, {
            action: "sendDocumentReminders.recordReminder",
            extra: { documentId: doc.id, userId: profile.id, reminderType },
          });
        }
      }
    }
  }

  return { sent };
}
