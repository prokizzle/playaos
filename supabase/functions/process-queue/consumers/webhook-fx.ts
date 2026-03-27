/**
 * Process webhook side effects for a single recipient.
 * Sends confirmation email + push notification.
 * Each sub-task is independent — partial failure is tolerable.
 */
export async function processWebhookFxMessage(message: Record<string, unknown>): Promise<void> {
  const {
    recipientId,
    recipientEmail,
    recipientName,
    payerAmount,
    isDonationOnly,
    hasPaidDues,
    portalUrl,
  } = message as {
    recipientId: string;
    recipientEmail: string;
    recipientName: string;
    payerAmount: number;
    isDonationOnly: boolean;
    hasPaidDues: boolean;
    portalUrl: string;
  };

  // Validate required fields
  if (!recipientEmail || !recipientId) {
    throw new Error("Missing required fields: recipientEmail or recipientId");
  }

  const errors: string[] = [];
  const firstName = recipientName?.split(" ")[0] || "there";

  // 1. Send confirmation email via Resend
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
    errors.push(`Email error: ${err instanceof Error ? err.message : "unknown"}`);
  }

  // 2. Send push notification via OneSignal
  try {
    const appId = Deno.env.get("ONESIGNAL_APP_ID");
    const apiKey = Deno.env.get("ONESIGNAL_REST_API_KEY");
    if (appId && apiKey) {
      const pushBody = hasPaidDues ? "You're on the roster!" : `Payment of $${payerAmount} received`;

      const response = await fetch("https://onesignal.com/api/v1/notifications", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Basic ${apiKey}`,
        },
        body: JSON.stringify({
          app_id: appId,
          include_aliases: { external_id: [recipientId] },
          contents: { en: pushBody },
          headings: { en: "Payment Received" },
          ios_category: "payment_confirmation",
          data: { type: "payment", amount: String(payerAmount), paymentUrl: portalUrl },
        }),
      });

      if (!response.ok) {
        errors.push(`Push failed: ${response.status}`);
      }
    } else {
      errors.push("OneSignal env vars not set");
    }
  } catch (err) {
    errors.push(`Push error: ${err instanceof Error ? err.message : "unknown"}`);
  }

  // If ALL sub-tasks failed, throw so the message retries
  if (errors.length === 2) {
    throw new Error(`All side effects failed: ${errors.join("; ")}`);
  }
}
