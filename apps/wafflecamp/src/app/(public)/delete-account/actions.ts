"use server";

import { logError, logWarning } from "@/lib/errors/logger";
import { assertLegacyBackend, PlayaosDeferredError } from "@/lib/playaos/legacy-only";

interface DeleteRequestResult {
  success: boolean;
  error?: string;
}

export async function submitDeleteRequest(formData: FormData): Promise<DeleteRequestResult> {
  // The request is sent through the legacy email queue (deferred row); fail
  // before any send rather than route it through legacy infrastructure, and
  // return a clean result instead of throwing into the error boundary.
  try {
    assertLegacyBackend("Account deletion request");
  } catch (error) {
    if (!(error instanceof PlayaosDeferredError)) throw error;
    logWarning(error.message, { action: "submitDeleteRequest.deferred" });
    return {
      success: false,
      error: "Online deletion requests are temporarily unavailable. Please email info@wafflecamp.com directly.",
    };
  }
  const name = (formData.get("name") as string)?.trim();
  const email = (formData.get("email") as string)?.trim();
  const reason = (formData.get("reason") as string)?.trim() || "No reason provided";

  if (!name || !email) {
    return { success: false, error: "Name and email are required." };
  }

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return { success: false, error: "Please enter a valid email address." };
  }

  const [localPart = "", emailDomain = "unknown"] = email.split("@");
  const redactedEmail = `${localPart.slice(0, 2)}***@${emailDomain}`;

  try {
    const payload = {
      type: "email" as const,
      from: "Waffles & House <noreply@updates.wafflecamp.com>",
      to: "info@wafflecamp.com",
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
        "This request was submitted via the data deletion form at wafflecamp.com/delete-account.",
        "Please respond within 30 days per GDPR/CCPA requirements.",
      ].join("\n"),
      emailType: "data_deletion_request",
    };

    if (process.env.EMAIL_PROVIDER === "ses") {
      try {
        const { publishEmailJob: publishViaSqs } = await import("@/lib/email/sqs-client");
        await publishViaSqs(payload);
      } catch (sqsError) {
        logError(sqsError, { action: "submitDeleteRequest.sqs.fallback", extra: { email: redactedEmail } });
        const { publishEmailJob } = await import("@/lib/queue/email-queue");
        await publishEmailJob(payload);
      }
    } else {
      const { publishEmailJob } = await import("@/lib/queue/email-queue");
      await publishEmailJob(payload);
    }

    return { success: true };
  } catch (error) {
    logError(error, { action: "submitDeleteRequest", extra: { email: redactedEmail } });
    return { success: false, error: "Failed to submit request. Please email info@wafflecamp.com directly." };
  }
}
