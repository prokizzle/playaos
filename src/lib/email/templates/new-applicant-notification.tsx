import { Link, Text } from "@react-email/components";

import type { EmailBaseContent, EmailTemplateContent } from "@/lib/email/email-content";
import { interpolateVariables } from "@/lib/email/email-content";
import { renderEmailBody } from "@/lib/email/render-email-body";

import { BaseTemplate, styles } from "./base-template";

interface NewApplicantNotificationProps {
  applicantName: string;
  applicantEmail: string;
  applicationsUrl: string;
  /** CMS content for heading/body/sign-off; applicant info and link stay code-driven */
  content?: EmailTemplateContent | null;
  baseContent?: EmailBaseContent | null;
}

/**
 * Admin notification sent to the contact email when a new application is submitted.
 */
export function NewApplicantNotificationEmail({
  applicantName,
  applicantEmail,
  applicationsUrl,
  content,
  baseContent,
}: NewApplicantNotificationProps) {
  const vars = { applicantName, applicantEmail, applicationsUrl };

  if (content) {
    return (
      <BaseTemplate
        preview={interpolateVariables(content.previewText || content.subject, vars)}
        baseContent={baseContent}
      >
        <Text style={styles.heading}>{interpolateVariables(content.heading, vars)}</Text>
        {content.body ? (
          renderEmailBody(content.body, vars)
        ) : (
          <Text style={styles.paragraph}>
            <strong>{applicantName}</strong> ({applicantEmail}) just submitted an application.
          </Text>
        )}
        <Text style={styles.paragraph}>
          <Link href={applicationsUrl} style={styles.button}>
            Review Applications
          </Link>
        </Text>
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
    <BaseTemplate preview={`New application from ${applicantName}`} baseContent={baseContent}>
      <Text style={styles.heading}>New Application Received</Text>
      <Text style={styles.paragraph}>
        <strong>{applicantName}</strong> ({applicantEmail}) just submitted an application.
      </Text>
      <Text style={styles.paragraph}>
        <Link href={applicationsUrl} style={styles.button}>
          Review Applications
        </Link>
      </Text>
    </BaseTemplate>
  );
}
