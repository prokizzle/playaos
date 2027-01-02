"use server";

import { supportRequestSchema } from "@playa-os/portal-data/email/support-request";
import { logError } from "@playa-os/portal-infra/errors/logger";

/**
 * Public support request (PLA-492).
 *
 * UNAUTHENTICATED, so every field is hostile input. This validates for the visitor's benefit and
 * hands the request to `POST /api/public/support-requests`, which validates again, rate-limits,
 * picks the recipient and queues the email. This app holds no email or queue credentials.
 *
 * Errors are returned rather than thrown: this is called from a client component and the visitor
 * needs to see what to fix.
 */
const formSchema = supportRequestSchema.extend({
  // A hidden field the visitor cannot correct, so a bad value is dropped instead of blocking them.
  camp: supportRequestSchema.shape.camp.catch(undefined),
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

  const parsed = formSchema.safeParse({
    name: field("name"),
    email: field("email"),
    subject: field("subject"),
    message: field("message"),
    camp: field("camp"),
  });

  if (!parsed.success) {
    // Surface the first field error — the form shows one message at a time.
    return { success: false, error: parsed.error.issues[0]?.message ?? "Please check the form and try again" };
  }

  try {
    // API_URL is server-only, so a deploy can enable support without the public pages that read
    // NEXT_PUBLIC_API_URL.
    const baseUrl = process.env.API_URL || process.env.NEXT_PUBLIC_API_URL;
    if (!baseUrl) throw new Error("API_URL or NEXT_PUBLIC_API_URL is required to send support requests");

    const res = await fetch(`${baseUrl}/api/public/support-requests`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(parsed.data),
      signal: AbortSignal.timeout(10_000),
      cache: "no-store",
    });
    if (!res.ok) throw new Error(`Support request API returned ${res.status}`);
  } catch (err) {
    logError(err, { action: "submitSupportRequest" });
    // Deliberately generic: the cause can name internal addresses or configuration.
    return { success: false, error: "We couldn't send your message. Please email us directly." };
  }

  return { success: true };
}
