import { getAppUrl } from "@/lib/app-url";
import { logError } from "@/lib/errors/logger";
import { fetchAllMemberReadiness } from "@/lib/gates/bulk";
import { pushNoop, sendPush } from "@/lib/notifications/push";
import { getEmailSendProps } from "@/lib/storyblok/email-content";
import { createClient, createServiceClient } from "@/lib/supabase/server";

import { sendEmail } from "./client";
import { DocumentReminderEmail } from "./templates/document-reminder";
import { GenericReminderEmail } from "./templates/generic-reminder";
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
    .in("status", ["active"])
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
      { defaultSubject: `Payment Reminder: $${amountOwedStr} due`, memberId: profile.user_id },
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

export async function sendLogisticsUndecidedReminders(): Promise<{ sent: number }> {
  // Cron context — no user session. Use service client to bypass RLS on member_camp_years.
  const supabase = createServiceClient();
  const baseUrl = getAppUrl();

  const { data: members, error } = await supabase
    .from("member_camp_years")
    .select(
      "user_id, transport_mode, arrival_date, departure_date, wants_bike_rental, cook_or_clean_preference, profiles:profiles!inner(name, email, status)",
    )
    .eq("year", new Date().getFullYear())
    .eq("attendance_response", "attending")
    .eq("profiles.status", "active");

  if (error) throw error;
  if (!members?.length) return { sent: 0 };

  const undecided = members.filter(
    (m) =>
      !m.transport_mode ||
      !m.arrival_date ||
      !m.departure_date ||
      m.wants_bike_rental === null ||
      !m.cook_or_clean_preference,
  );

  let sent = 0;

  for (const member of undecided) {
    const profile = member.profiles as { name: string | null; email: string | null } | null;
    if (!profile?.email) continue;

    const missingFields: string[] = [];
    if (!member.transport_mode) missingFields.push("how you are getting to playa");
    if (!member.arrival_date) missingFields.push("your arrival date");
    if (!member.departure_date) missingFields.push("your departure date");
    if (member.wants_bike_rental === null) missingFields.push("whether you want a bike");
    if (!member.cook_or_clean_preference) missingFields.push("your cook/clean preference");

    if (!missingFields.length) continue;

    const firstName = profile.name?.split(" ")[0] ?? "there";
    const body = `We still need to know: ${missingFields.join(", ")}. Please update your profile at ${baseUrl}/member/profile.`;

    const result = await sendEmail({
      to: profile.email,
      subject: "A few logistics questions for camp",
      react: GenericReminderEmail({
        firstName,
        body,
        actionUrl: `${baseUrl}/member/profile`,
        actionLabel: "Update Profile",
      }),
      memberId: member.user_id,
      emailType: "logistics_undecided",
    });

    if (result.success) {
      sent++;
      sendPush({
        userIds: [member.user_id],
        title: "Camp logistics",
        body: `Please update: ${missingFields.slice(0, 2).join(", ")}${missingFields.length > 2 ? " and more" : ""}`,
        category: "logistics_undecided",
        data: { type: "logistics", actionUrl: `${baseUrl}/member/profile` },
      }).catch(pushNoop);
    }
  }

  return { sent };
}

export async function sendPhotoAvatarReminders(): Promise<{ sent: number }> {
  // Cron context — service client bypasses RLS on member_camp_years join.
  const supabase = createServiceClient();
  const baseUrl = getAppUrl();

  const { data: members, error } = await supabase
    .from("profiles")
    .select("id, name, email, profile_photo_path, member_camp_years!inner(attendance_response)")
    .is("profile_photo_path", null)
    .eq("status", "active")
    .eq("onboarding_password_done", true)
    .eq("member_camp_years.attendance_response", "attending")
    .eq("member_camp_years.year", new Date().getFullYear());

  if (error) throw error;
  if (!members?.length) return { sent: 0 };

  let sent = 0;

  for (const member of members) {
    if (!member.email) continue;

    const firstName = member.name?.split(" ")[0] ?? "there";
    const photoUrl = `${baseUrl}/member/profile`;

    const result = await sendEmail({
      to: member.email,
      subject: "Upload your photo for the camp directory",
      react: GenericReminderEmail({
        firstName,
        body: "Please upload a profile photo for the camp directory. This helps everyone recognize you on playa!",
        actionUrl: photoUrl,
        actionLabel: "Upload Photo",
      }),
      memberId: member.id,
      emailType: "photo_avatar",
    });

    if (result.success) {
      sent++;
      sendPush({
        userIds: [member.id],
        title: "Upload your photo",
        body: "Add a profile photo for the camp directory",
        category: "photo_avatar",
        data: { type: "photo", actionUrl: photoUrl },
      }).catch(pushNoop);
    }
  }

  return { sent };
}

export async function sendPhotoFullsizeReminders(): Promise<{ sent: number }> {
  // Cron context — service client bypasses RLS on member_camp_years join.
  const supabase = createServiceClient();
  const baseUrl = getAppUrl();

  const { data: members, error } = await supabase
    .from("profiles")
    .select(
      "id, name, email, profile_photo_path, profile_photo_original_path, member_camp_years!inner(attendance_response)",
    )
    .not("profile_photo_path", "is", null)
    .is("profile_photo_original_path", null)
    .eq("status", "active")
    .eq("member_camp_years.attendance_response", "attending")
    .eq("member_camp_years.year", new Date().getFullYear());

  if (error) throw error;
  if (!members?.length) return { sent: 0 };

  let sent = 0;

  for (const member of members) {
    if (!member.email) continue;

    const firstName = member.name?.split(" ")[0] ?? "there";
    const photoUrl = `${baseUrl}/member/profile`;

    const result = await sendEmail({
      to: member.email,
      subject: "We need a full-size photo for the camp directory",
      react: GenericReminderEmail({
        firstName,
        body: "You uploaded a profile photo, but we also need a full-resolution version for the printed camp directory. Please upload your original photo.",
        actionUrl: photoUrl,
        actionLabel: "Upload Full-Size Photo",
      }),
      memberId: member.id,
      emailType: "photo_fullsize",
    });

    if (result.success) {
      sent++;
      sendPush({
        userIds: [member.id],
        title: "Full-size photo needed",
        body: "Upload the original photo for the printed camp directory",
        category: "photo_fullsize",
        data: { type: "photo", actionUrl: photoUrl },
      }).catch(pushNoop);
    }
  }

  return { sent };
}

export async function sendAttendanceNudgeReminders(): Promise<{ sent: number }> {
  // Cron context — service client bypasses RLS on member_camp_years.
  const supabase = createServiceClient();
  const baseUrl = getAppUrl();

  const { data: members, error } = await supabase
    .from("member_camp_years")
    .select("user_id, attendance_response, profiles:profiles!inner(name, email, status)")
    .eq("year", new Date().getFullYear())
    .eq("attendance_response", "undecided")
    .eq("profiles.status", "active");

  if (error) throw error;
  if (!members?.length) return { sent: 0 };

  let sent = 0;

  for (const member of members) {
    const profile = member.profiles as { name: string | null; email: string | null; status: string | null } | null;
    if (!profile?.email) continue;

    const firstName = profile.name?.split(" ")[0] ?? "there";
    const profileUrl = `${baseUrl}/member/profile`;

    const result = await sendEmail({
      to: profile.email,
      subject: "Are you coming to camp this year?",
      react: GenericReminderEmail({
        firstName,
        body: "We noticed you haven't confirmed whether you are attending camp this year. Please let us know your plans so we can plan accordingly!",
        actionUrl: profileUrl,
        actionLabel: "Update Status",
      }),
      memberId: member.user_id,
      emailType: "attendance_nudge",
    });

    if (result.success) {
      sent++;
      sendPush({
        userIds: [member.user_id],
        title: "Camp plans?",
        body: "Let us know if you are attending camp this year",
        category: "attendance_nudge",
        data: { type: "attendance", actionUrl: profileUrl },
      }).catch(pushNoop);
    }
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
      { defaultSubject: "Quick reminder: complete your onboarding", memberId: member.id },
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
        { defaultSubject: `Action Required: Sign ${doc.name}`, memberId: profile.id },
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
        templateVariables: { firstName, documentName, deadline: deadlineStr, signUrl, reminderType },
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
