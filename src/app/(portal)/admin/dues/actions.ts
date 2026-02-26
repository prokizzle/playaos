"use server";

import { sendBulkEmails, sendEmail } from "@/lib/email/client";
import { PaymentReminderEmail } from "@/lib/email/templates/payment-reminder";
import { withErrorHandling } from "@/lib/errors/handler";
import { requireAuth } from "@/lib/errors/helpers";
import type { Result } from "@/lib/errors/result";
import { pushNoop, sendPush } from "@/lib/notifications/push";
import {
  fetchEmailBaseContent,
  fetchEmailTemplateContent,
  getEmailSendProps,
  interpolateTemplateContent,
  interpolateVariables,
} from "@/lib/storyblok/email-content";
import { createServiceClient } from "@/lib/supabase/server";

const PAYMENT_URL =
  process.env.NEXT_PUBLIC_GIVEBUTTER_URL ||
  `${process.env.NEXT_PUBLIC_APP_URL || "https://app.wafflecamp.com"}/member/payments`;

export async function sendPaymentNudge(userId: string): Promise<Result<void>> {
  return withErrorHandling(
    async () => {
      await requireAuth();
      const supabase = createServiceClient();

      const { data, error } = await supabase
        .from("user_payment_status")
        .select("user_id, name, email, amount_owed, amount_paid")
        .eq("user_id", userId)
        .single();

      if (error || !data) throw new Error("Member not found");
      if (!data.email || !data.name) throw new Error("Member missing email or name");

      const balance = (data.amount_owed || 0) - (data.amount_paid || 0);
      const firstName = data.name.split(" ")[0];
      const amountOwedStr = balance.toFixed(2);
      const dueDate = "ASAP";
      const { subject, baseContent, templateContent } = await getEmailSendProps(
        "payment_reminder",
        { firstName, amountOwed: amountOwedStr, dueDate, paymentUrl: PAYMENT_URL },
        { defaultSubject: `Payment Reminder: $${amountOwedStr} due` },
      );
      await sendEmail({
        to: data.email,
        subject,
        react: PaymentReminderEmail({
          firstName,
          amountOwed: balance,
          dueDate,
          paymentUrl: PAYMENT_URL,
          content: templateContent,
          baseContent,
        }),
        memberId: data.user_id ?? undefined,
        emailType: "payment_nudge",
      });

      if (data.user_id) {
        sendPush({
          userIds: [data.user_id],
          title: "Payment Reminder",
          body: `You have $${balance.toFixed(2)} due`,
          category: "payment_nudge",
          data: { type: "payment", amount: balance.toFixed(2), paymentUrl: PAYMENT_URL },
        }).catch(pushNoop);
      }
    },
    { action: "sendPaymentNudge" },
  );
}

export async function sendBulkPaymentNudge(userIds: string[]): Promise<Result<{ sent: number; failed: number }>> {
  return withErrorHandling(
    async () => {
      await requireAuth();
      const supabase = createServiceClient();

      const { data, error } = await supabase
        .from("user_payment_status")
        .select("user_id, name, email, amount_owed, amount_paid")
        .in("user_id", userIds);

      if (error || !data) throw new Error("Failed to fetch member payment data");

      const membersToNudge = data.filter((m) => m.email && m.name && m.user_id);

      // Fetch Storyblok content once for all members (avoids N+1 CMS calls)
      const [baseContent, rawTemplate] = await Promise.all([
        fetchEmailBaseContent("published"),
        fetchEmailTemplateContent("payment_reminder", "published"),
      ]);

      const emails: Array<{
        to: string;
        subject: string;
        react: ReturnType<typeof PaymentReminderEmail>;
        memberId: string;
      }> = [];
      for (const m of membersToNudge) {
        const balance = (m.amount_owed || 0) - (m.amount_paid || 0);
        const firstName = (m.name as string).split(" ")[0];
        const amountOwedStr = balance.toFixed(2);
        const dueDate = "ASAP";
        const vars = { firstName, amountOwed: amountOwedStr, dueDate, paymentUrl: PAYMENT_URL };
        const subject =
          rawTemplate?.subject != null && rawTemplate.subject.trim() !== ""
            ? interpolateVariables(rawTemplate.subject, vars)
            : `Payment Reminder: $${amountOwedStr} due`;
        const templateContent = rawTemplate ? interpolateTemplateContent(rawTemplate, vars) : null;
        emails.push({
          to: m.email as string,
          subject,
          react: PaymentReminderEmail({
            firstName,
            amountOwed: balance,
            dueDate,
            paymentUrl: PAYMENT_URL,
            content: templateContent,
            baseContent,
          }),
          memberId: m.user_id as string,
        });
      }

      const result = await sendBulkEmails(emails, "payment_nudge");

      // Fire-and-forget push for each member
      for (const m of data.filter((m) => m.user_id)) {
        const balance = (m.amount_owed || 0) - (m.amount_paid || 0);
        sendPush({
          userIds: [m.user_id as string],
          title: "Payment Reminder",
          body: `You have $${balance.toFixed(2)} due`,
          category: "payment_nudge",
          data: { type: "payment", amount: balance.toFixed(2), paymentUrl: PAYMENT_URL },
        }).catch(pushNoop);
      }

      return { sent: result.succeeded, failed: result.failed };
    },
    { action: "sendBulkPaymentNudge" },
  );
}
