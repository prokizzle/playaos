import { Link, Text } from "@react-email/components";

import { renderCmsBody } from "@/lib/email/render-cms-body";
import type { EmailBaseContent, EmailTemplateContent } from "@/lib/storyblok/email-content";
import { interpolateVariables } from "@/lib/storyblok/email-content";

import { BaseTemplate, styles } from "./base-template";

interface InterviewerAssignedProps {
  interviewerFirstName: string;
  applicantName: string;
  applicationUrl: string;
  content?: EmailTemplateContent | null;
  baseContent?: EmailBaseContent | null;
}

const DEFAULTS: EmailTemplateContent = {
  subject: "New interview assignment: {{applicantName}}",
  previewText: "You've been assigned as interviewer for {{applicantName}}",
  heading: "New Interview Assignment",
  body: `Hi {{interviewerFirstName}},

You've been assigned as the interviewer for **{{applicantName}}**. Please review their application and reach out to schedule an interview.`,
  ctaText: "View Application",
  ctaUrl: "{{applicationUrl}}",
  signOff: "",
  signOffName: "",
};

export function InterviewerAssignedEmail({
  interviewerFirstName,
  applicantName,
  applicationUrl,
  content,
  baseContent,
}: InterviewerAssignedProps) {
  const c = content ?? DEFAULTS;
  const vars = { interviewerFirstName, applicantName, applicationUrl };

  return (
    <BaseTemplate preview={interpolateVariables(c.previewText || c.subject, vars)} baseContent={baseContent}>
      <Text style={styles.heading}>{interpolateVariables(c.heading, vars)}</Text>

      {renderCmsBody(c.body, vars)}

      {c.ctaUrl && c.ctaText && (
        <Link href={interpolateVariables(c.ctaUrl, vars)} style={styles.button}>
          {interpolateVariables(c.ctaText, vars)}
        </Link>
      )}

      <Text style={styles.paragraph}>
        Once you&apos;ve completed the interview, mark it as complete in the admin panel and add any notes or red flags.
      </Text>
    </BaseTemplate>
  );
}
