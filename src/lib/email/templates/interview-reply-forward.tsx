import { Section, Text } from "@react-email/components";

import { nl2br } from "@/lib/email/nl2br";
import type { EmailBaseContent } from "@/lib/storyblok/email-content";

import { BaseTemplate, styles } from "./base-template";

interface InterviewReplyForwardProps {
  fromEmail: string;
  messageBody: string;
  subject: string;
  baseContent?: EmailBaseContent | null;
}

export function InterviewReplyForwardEmail({
  fromEmail,
  messageBody,
  subject,
  baseContent,
}: InterviewReplyForwardProps) {
  return (
    <BaseTemplate preview={`Reply from ${fromEmail}`} baseContent={baseContent}>
      <Text style={styles.heading}>Interview Reply Received</Text>

      <Text style={styles.paragraph}>An applicant replied to their interview invite:</Text>

      <Section style={styles.highlight}>
        <Text style={{ ...styles.paragraph, margin: 0 }}>{nl2br(messageBody)}</Text>
      </Section>

      <Text style={{ ...styles.paragraph, fontSize: "13px", color: "#666" }}>
        From: {fromEmail}
        {subject && (
          <>
            <br />
            Subject: {subject}
          </>
        )}
      </Text>

      <Text style={styles.paragraph}>Reply to this email to continue the conversation with the applicant.</Text>
    </BaseTemplate>
  );
}
