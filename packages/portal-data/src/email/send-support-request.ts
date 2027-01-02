import { logError } from "@playa-os/portal-infra/errors/logger";
import { enqueue, isQueueEnabled } from "@playa-os/queue";
import { render } from "react-email";

import { getDefaultEmailFrom, getDefaultEmailFromName } from "../contracts/emails";
import { getSupportContactEmail, type SupportRequestInput } from "./support-request";
import { SupportRequestEmail } from "./templates/support-request";

/** A newline in an email header value is an injection vector. */
const headerSafe = (value: string) => value.replace(/[\r\n]+/g, " ").trim();

/**
 * Queue a public support request for the platform's support inbox (PLA-492).
 *
 * Not `sendEmail()`: that needs an `orgId` for provider choice, logging and suppression, and this
 * mail has no org. Suppression would also be harmful here, because the recipient is our own inbox.
 *
 * The recipient is SUPPORT_INBOX_EMAIL, or CONTACT_EMAIL when that is unset. Use the first for a
 * private inbox: CONTACT_EMAIL is shown to visitors and in camp emails. The requester's address is only ever `replyTo` and body
 * text, so this cannot relay mail to a third party.
 *
 * Returns false, after logging why, unless the message is on the queue.
 */
export async function sendSupportRequestEmail(input: SupportRequestInput): Promise<boolean> {
  const to = process.env.SUPPORT_INBOX_EMAIL?.trim() || getSupportContactEmail();
  if (!to) {
    logError(new Error("SUPPORT_INBOX_EMAIL and CONTACT_EMAIL are unset — support request not sent"), {
      action: "sendSupportRequestEmail.misconfigured",
    });
    return false;
  }

  // There is no second delivery path and nothing else records the request, so a disabled queue
  // is a failure here, unlike a marketplace reply, which is already stored.
  if (!isQueueEnabled("email")) {
    logError(new Error("QUEUE_ENABLED does not include email — support request not sent"), {
      action: "sendSupportRequestEmail.queueDisabled",
    });
    return false;
  }

  try {
    // Same sender as queued mail from sendEmail(). SES rejects an unverified sender only after the
    // visitor has been told the message was sent, so this must not read a different env var.
    const fromName = process.env.EMAIL_FROM_NAME || getDefaultEmailFromName();
    const fromAddress = process.env.EMAIL_FROM || getDefaultEmailFrom();

    await enqueue("email", {
      type: "email",
      to: headerSafe(to),
      subject: headerSafe(`[Support${input.camp ? `: ${input.camp}` : ""}] ${input.subject}`),
      emailType: "support_request",
      html: await render(SupportRequestEmail(input)),
      from: headerSafe(`${fromName} <${fromAddress.trim()}>`),
      orgId: "",
      replyTo: headerSafe(input.email),
      retryCount: 0,
    });
    return true;
  } catch (err) {
    logError(err, { action: "sendSupportRequestEmail.enqueue", extra: { camp: input.camp } });
    return false;
  }
}
