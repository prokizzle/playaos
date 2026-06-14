import { sendEmail } from "../email/client";
import { BroadcastEmail } from "../email/templates/broadcast";
import type { AnnouncementRecipient } from "./types";

export async function sendAnnouncementEmails(input: {
  recipients: AnnouncementRecipient[];
  orgId: string;
  subject: string;
  body: string;
}): Promise<number> {
  let sent = 0;
  for (const recipient of input.recipients) {
    const result = await sendEmail({
      to: recipient.email,
      subject: input.subject,
      react: BroadcastEmail({
        firstName: recipient.firstName || recipient.name || "",
        subject: input.subject,
        body: input.body,
      }),
      memberId: recipient.id,
      emailType: "announcement",
      orgId: input.orgId,
    });
    if (result.success) sent++;
  }
  return sent;
}
