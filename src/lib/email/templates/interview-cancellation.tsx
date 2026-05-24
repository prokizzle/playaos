import { getCampBranding } from "@playa-os/portal-data/config/camp";
import { Link, Text } from "@react-email/components";
import { format } from "date-fns";
import { toZonedTime } from "date-fns-tz";

import type { EmailBaseContent, EmailTemplateContent } from "@/lib/email/email-content";
import { interpolateVariables } from "@/lib/email/email-content";
import { renderEmailBody } from "@/lib/email/render-email-body";

import { BaseTemplate, styles } from "./base-template";

interface InterviewCancellationProps {
  candidateName: string;
  wasAt: Date;
  timezone: string;
  rebookUrl?: string;
  isInterviewerCopy?: boolean;
  /** CMS content — omit or pass null to use hardcoded copy */
  content?: EmailTemplateContent | null;
  baseContent?: EmailBaseContent | null;
}

function getCandidateDefaults(): EmailTemplateContent {
  const camp = getCampBranding();
  return {
    subject: `Interview Cancelled - ${camp.name}`,
    previewText: `Your ${camp.name} interview has been cancelled`,
    heading: "Interview Cancelled",
    body: "Hi {{candidateName}}, your interview scheduled for {{wasAtDate}} has been cancelled.",
    ctaText: "Schedule New Interview",
    ctaUrl: "{{rebookUrl}}",
    signOff: "If you have any questions, just reply to this email.",
    signOffName: "",
  };
}

function getInterviewerDefaults(): EmailTemplateContent {
  return {
    subject: "Interview Cancelled: {{candidateName}}",
    previewText: "Interview with {{candidateName}} cancelled",
    heading: "Interview Cancelled",
    body: "The interview with {{candidateName}} scheduled for {{wasAtDate}} has been cancelled.",
    ctaText: "",
    ctaUrl: "",
    signOff: "",
    signOffName: "",
  };
}

export function InterviewCancellationEmail({
  candidateName,
  wasAt,
  timezone,
  rebookUrl,
  isInterviewerCopy,
  content,
  baseContent,
}: InterviewCancellationProps) {
  const localTime = toZonedTime(wasAt, timezone);
  const formattedDate = format(localTime, "EEEE, MMMM d 'at' h:mm a");
  const vars: Record<string, string> = {
    candidateName,
    wasAtDate: formattedDate,
    rebookUrl: rebookUrl ?? "",
  };
  const camp = getCampBranding();
  const c = content ?? (isInterviewerCopy ? getInterviewerDefaults() : getCandidateDefaults());

  if (content) {
    return (
      <BaseTemplate preview={interpolateVariables(c.previewText || c.subject, vars)} baseContent={baseContent}>
        <Text style={styles.heading}>{interpolateVariables(c.heading, vars)}</Text>
        {renderEmailBody(c.body, vars)}
        {c.ctaText && c.ctaUrl && rebookUrl && (
          <Link href={interpolateVariables(c.ctaUrl, vars)} style={styles.button}>
            {interpolateVariables(c.ctaText, vars)}
          </Link>
        )}
        {c.signOff && (
          <Text style={styles.paragraph}>
            {interpolateVariables(c.signOff, vars)}
            {c.signOffName && (
              <>
                <br />
                {c.signOffName}
              </>
            )}
          </Text>
        )}
      </BaseTemplate>
    );
  }

  if (isInterviewerCopy) {
    return (
      <BaseTemplate preview={`Interview with ${candidateName} cancelled`} baseContent={baseContent}>
        <Text style={styles.heading}>Interview Cancelled</Text>

        <Text style={styles.paragraph}>
          The interview with <strong>{candidateName}</strong> scheduled for {formattedDate} has been cancelled.
        </Text>

        <Text style={styles.paragraph}>The time slot is now free on your calendar.</Text>
      </BaseTemplate>
    );
  }

  return (
    <BaseTemplate preview={`Your ${camp.name} interview has been cancelled`} baseContent={baseContent}>
      <Text style={styles.heading}>Interview Cancelled</Text>

      <Text style={styles.paragraph}>Hi {candidateName},</Text>

      <Text style={styles.paragraph}>
        Your interview that was scheduled for <strong>{formattedDate}</strong> has been cancelled.
      </Text>

      {rebookUrl && (
        <>
          <Text style={styles.paragraph}>
            If you&apos;d like to reschedule, you can book a new time using the link below:
          </Text>

          <Link href={rebookUrl} style={styles.button}>
            Schedule New Interview
          </Link>
        </>
      )}

      <Text style={styles.paragraph}>If you have any questions, just reply to this email.</Text>
    </BaseTemplate>
  );
}
