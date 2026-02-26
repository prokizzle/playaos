import { Hr, Text } from "@react-email/components";

import { nl2br } from "@/lib/email/nl2br";
import type { EmailBaseContent } from "@/lib/storyblok/email-content";

import { BaseTemplate, styles } from "./base-template";

interface ApplicationMessageProps {
  applicantName: string;
  subject: string;
  body: string;
  /** CMS base content for header/footer */
  baseContent?: EmailBaseContent | null;
}

export function ApplicationMessage({ applicantName, subject, body, baseContent }: ApplicationMessageProps) {
  return (
    <BaseTemplate preview={subject} baseContent={baseContent}>
      <Text style={styles.heading}>{subject}</Text>

      <Text style={styles.paragraph}>Hi {applicantName},</Text>

      <Text style={styles.paragraph}>{nl2br(body)}</Text>

      <Hr style={{ borderColor: "#e6ebf1", margin: "24px 0" }} />

      <Text style={{ ...styles.paragraph, color: "#8898aa", fontSize: "14px" }}>
        You can reply directly to this email and we&apos;ll receive your message.
      </Text>
    </BaseTemplate>
  );
}
