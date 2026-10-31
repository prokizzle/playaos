import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

/**
 * Process webhook side effects for a single recipient.
 * Sends confirmation email + records an in-app notification (PLA-532: OneSignal removed).
 * Each sub-task is independent — partial failure is tolerable.
 */
export async function processWebhookFxMessage(
  message: Record<string, unknown>,
): Promise<void> {
  const {
    recipientId,
    recipientEmail,
    recipientName,
    payerAmount,
    isDonationOnly,
    hasPaidDues,
    portalUrl,
    orgId,
  } = message as {
    recipientId: string;
    recipientEmail: string;
    recipientName: string;
    payerAmount: number;
    isDonationOnly: boolean;
    hasPaidDues: boolean;
    portalUrl: string;
    orgId: string;
  };

  // Validate required fields
  if (!recipientEmail || !recipientId) {
    throw new Error("Missing required fields: recipientEmail or recipientId");
  }

  const errors: string[] = [];
  const expectedTaskCount = Deno.env.get("PLAYAOS_DEMO_MODE") === "1" ? 1 : 2;
  const firstName = recipientName?.split(" ")[0] || "there";

  // 1. Send confirmation email via Resend unless this isolated project suppresses delivery.
  if (Deno.env.get("PLAYAOS_DEMO_MODE") !== "1") {
    try {
      const resendApiKey = Deno.env.get("RESEND_API_KEY");
      if (resendApiKey) {
        const subject = isDonationOnly
          ? "Thank you for your donation!"
          : hasPaidDues
          ? "You're on the roster!"
          : "Payment received";

        const html = `<p>Hi ${firstName},</p><p>${
          isDonationOnly
            ? `Thank you for your generous donation of $${payerAmount}!`
            : hasPaidDues
            ? `Your payment of $${payerAmount} has been received. You're on the roster!`
            : `Your payment of $${payerAmount} has been received.`
        }</p><p><a href="${portalUrl}">View your portal</a></p>`;

        const response = await fetch("https://api.resend.com/emails", {
          method: "POST",
          headers: {
            Authorization: `Bearer ${resendApiKey}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            from: Deno.env.get("EMAIL_FROM") || "PlayaOS <noreply@playaos.app>",
            to: recipientEmail,
            subject,
            html,
          }),
        });

        if (!response.ok) {
          errors.push(`Email failed: ${response.status}`);
        }
      } else {
        errors.push("RESEND_API_KEY not set");
      }
    } catch (err) {
      errors.push(
        `Email error: ${err instanceof Error ? err.message : "unknown"}`,
      );
    }
  }

  // 2. Record an in-app notification (PLA-532: OneSignal removed). Realtime listeners on
  //    notification_log deliver the toast to the recipient when they're online.
  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!orgId) {
      // org_id is NOT NULL; a payload missing orgId can't be logged — record and skip the
      // insert rather than letting it fail on the constraint.
      errors.push("Notification skipped: missing orgId");
    } else if (supabaseUrl && serviceRoleKey) {
      const supabase = createClient(supabaseUrl, serviceRoleKey);
      const notifBody = hasPaidDues
        ? "You're on the roster!"
        : `Payment of $${payerAmount} received`;

      const { error } = await supabase.from("notification_log").insert({
        user_ids: [recipientId],
        category: "payment_confirmation",
        title: "Payment Received",
        body: notifBody,
        data: {
          type: "payment",
          amount: String(payerAmount),
          paymentUrl: portalUrl,
        },
        status: "sent",
        sent_at: new Date().toISOString(),
        org_id: orgId,
      });

      if (error) {
        errors.push(`Notification log failed: ${error.message}`);
      }
    } else {
      errors.push("Supabase env vars not set");
    }
  } catch (err) {
    errors.push(
      `Notification error: ${err instanceof Error ? err.message : "unknown"}`,
    );
  }

  // If ALL sub-tasks failed, throw so the message retries
  if (errors.length === expectedTaskCount) {
    throw new Error(`All side effects failed: ${errors.join("; ")}`);
  }
}
