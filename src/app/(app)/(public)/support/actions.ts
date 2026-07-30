"use server";

import { sendSupportRequestEmail } from "@playa-os/portal-data/email/support-request";
import { z } from "zod";

/**
 * Public support request (PLA-492).
 *
 * UNAUTHENTICATED and rate-limited by nothing but Resend's own queue, so treat every field as
 * hostile input:
 *
 *   - Zod validates and bounds every field. The length caps are the real guard — without them a
 *     single request can post a multi-megabyte body straight into an email.
 *   - The requester's address is used ONLY as `replyTo` and as body text. It never becomes the
 *     `to`, so this cannot be used to relay mail to a third party; the recipient is always our
 *     own CONTACT_EMAIL.
 *   - The message is rendered as text by react-email, not as HTML, so markup in it is escaped.
 *
 * Errors are returned rather than thrown: this is called from a client component and the visitor
 * needs to see what to fix.
 */
const supportRequestSchema = z.object({
  name: z.string().trim().min(1, "Please enter your name").max(100, "Name is too long"),
  email: z.string().trim().email("Please enter a valid email address").max(254),
  subject: z.string().trim().min(1, "Please enter a subject").max(200, "Subject is too long"),
  message: z
    .string()
    .trim()
    .min(10, "Please describe your issue in a little more detail")
    .max(5000, "Message is too long — please keep it under 5000 characters"),
});

export type SupportRequestResult = { success: true } | { success: false; error: string };

export async function submitSupportRequest(formData: FormData): Promise<SupportRequestResult> {
  // FormData.get returns `FormDataEntryValue | null` — a missing field yields null and an
  // uploaded file yields a File. Handing either straight to z.string() replaces the friendly
  // message with "Expected string, received null", so normalize to a string first: a non-string
  // entry becomes "" and then fails the same min() check a blank field does.
  const field = (key: string): string => {
    const value = formData.get(key);
    return typeof value === "string" ? value : "";
  };

  const parsed = supportRequestSchema.safeParse({
    name: field("name"),
    email: field("email"),
    subject: field("subject"),
    message: field("message"),
  });

  if (!parsed.success) {
    // Surface the first field error — the form shows one message at a time.
    return { success: false, error: parsed.error.issues[0]?.message ?? "Please check the form and try again" };
  }

  // The recipient, subject prefix, replyTo and template all live on the portal-data side —
  // see sendSupportRequestEmail for why the template cannot cross this boundary.
  const result = await sendSupportRequestEmail(parsed.data);

  if (!result.success) {
    // Deliberately generic: the Resend error can name internal addresses or configuration.
    return { success: false, error: "We couldn't send your message. Please email us directly." };
  }

  return { success: true };
}
