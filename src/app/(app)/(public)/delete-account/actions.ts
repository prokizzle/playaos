"use server";

import { getCampBranding } from "@playa-os/portal-data/config/camp";
import { logError } from "@playa-os/portal-infra/errors/logger";

import { enqueueResend, getResend } from "@/lib/email/resend-client";

interface DeleteRequestResult {
  success: boolean;
  error?: string;
}

export async function submitDeleteRequest(formData: FormData): Promise<DeleteRequestResult> {
  const name = (formData.get("name") as string)?.trim();
  const email = (formData.get("email") as string)?.trim();
  const reason = (formData.get("reason") as string)?.trim() || "No reason provided";

  if (!name || !email) {
    return { success: false, error: "Name and email are required." };
  }

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return { success: false, error: "Please enter a valid email address." };
  }

  const branding = getCampBranding();
  try {
    await enqueueResend(() =>
      getResend().emails.send({
        from: `${branding.emailFromName} <${branding.emailFrom}>`,
        to: branding.contactEmail,
        subject: `Data Deletion Request from ${name}`,
        replyTo: email,
        text: [
          "Data Deletion Request",
          "=====================",
          "",
          `Name: ${name}`,
          `Email: ${email}`,
          `Reason: ${reason}`,
          "",
          `Submitted: ${new Date().toISOString()}`,
          "",
          "This request was submitted via the camp data deletion form.",
          "Please respond within 30 days per GDPR/CCPA requirements.",
        ].join("\n"),
      }),
    );

    return { success: true };
  } catch (error) {
    logError(error, { action: "submitDeleteRequest", extra: { email } });
    return { success: false, error: `Failed to submit request. Please email ${branding.contactEmail} directly.` };
  }
}
