import { Link, Section, Text } from "@react-email/components";

import { renderCmsBody } from "@/lib/email/render-cms-body";
import type { EmailBaseContent, EmailTemplateContent } from "@/lib/storyblok/email-content";
import { interpolateVariables } from "@/lib/storyblok/email-content";

import { BaseTemplate, styles } from "./base-template";

interface DocumentReminderProps {
  firstName: string;
  documentName: string;
  deadline: string;
  signUrl: string;
  reminderType: "initial" | "7day" | "3day" | "1day" | "overdue";
  /** CMS content — omit or pass null to use hardcoded copy */
  content?: EmailTemplateContent | null;
  baseContent?: EmailBaseContent | null;
}

const URGENCY_TEXT: Record<DocumentReminderProps["reminderType"], string> = {
  initial: "Please sign this document at your earliest convenience.",
  "7day": "You have 7 days remaining to sign this document.",
  "3day": "Only 3 days left to sign this document.",
  "1day": "This document is due tomorrow.",
  overdue: "This document is now overdue. Please sign immediately.",
};

export function DocumentReminderEmail({
  firstName,
  documentName,
  deadline,
  signUrl,
  reminderType,
  content,
  baseContent,
}: DocumentReminderProps) {
  const vars = { firstName, documentName, deadline, signUrl };

  if (content) {
    return (
      <BaseTemplate
        preview={interpolateVariables(content.previewText || content.subject, vars)}
        baseContent={baseContent}
      >
        <Text style={styles.heading}>{interpolateVariables(content.heading, vars)}</Text>
        {content.body ? renderCmsBody(content.body, vars) : null}
        <Section style={styles.highlight}>
          <Text style={{ ...styles.paragraph, margin: 0, fontWeight: "bold" }}>📄 {documentName}</Text>
          <Text style={{ ...styles.paragraph, margin: "8px 0 0" }}>Due: {deadline}</Text>
        </Section>
        {content.ctaText && content.ctaUrl ? (
          <Link href={interpolateVariables(content.ctaUrl, vars)} style={styles.button}>
            {interpolateVariables(content.ctaText, vars)}
          </Link>
        ) : (
          <Link href={signUrl} style={styles.button}>
            Sign Document
          </Link>
        )}
        {content.signOff && (
          <Text style={styles.paragraph}>
            {interpolateVariables(content.signOff, vars)}
            {content.signOffName ? ` ${content.signOffName}` : ""}
          </Text>
        )}
      </BaseTemplate>
    );
  }

  return (
    <BaseTemplate preview={`Document signature required: ${documentName}`} baseContent={baseContent}>
      <Text style={styles.heading}>Document Signature Required</Text>

      <Text style={styles.paragraph}>Hi {firstName},</Text>

      <Text style={styles.paragraph}>{URGENCY_TEXT[reminderType]}</Text>

      <Section style={styles.highlight}>
        <Text style={{ ...styles.paragraph, margin: 0, fontWeight: "bold" }}>📄 {documentName}</Text>
        <Text style={{ ...styles.paragraph, margin: "8px 0 0" }}>Due: {deadline}</Text>
      </Section>

      <Link href={signUrl} style={styles.button}>
        Sign Document
      </Link>

      <Text style={styles.paragraph}>
        This document is required for your participation in camp. If you have any questions about the contents, please
        reach out.
      </Text>
    </BaseTemplate>
  );
}
