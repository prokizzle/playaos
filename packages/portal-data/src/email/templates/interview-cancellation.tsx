import { getCampBranding } from "@playa-os/portal-data/config/camp";
import { Link, Text } from "@react-email/components";
import { format } from "date-fns";
import { toZonedTime } from "date-fns-tz";

import type { EmailBaseContent, EmailTemplateContent } from "../email-content";
import { interpolateVariables } from "../email-content";
import { renderEmailBody } from "../render-email-body";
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
    subject: `Vibe Check Cancelled - ${camp.name}`,
    previewText: `Your ${camp.name} vibe check has been cancelled`,
    heading: "Vibe Check Cancelled",
    body: "Hi {{candidateName}}, your vibe check scheduled for {{wasAtDate}} has been cancelled.",
    ctaText: "Schedule New Vibe Check",
    ctaUrl: "{{rebookUrl}}",
    signOff: "If you have any questions, just reply to this email.",
    signOffName: "",
  };
}

function getInterviewerDefaults(): EmailTemplateContent {
  return {
    subject: "Vibe Check Cancelled: {{candidateName}}",
    previewText: "Vibe check with {{candidateName}} cancelled",
    heading: "Vibe Check Cancelled",
    body: "The vibe check with {{candidateName}} scheduled for {{wasAtDate}} has been cancelled.",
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
      <BaseTemplate preview={`Vibe check with ${candidateName} cancelled`} baseContent={baseContent}>
        <Text style={styles.heading}>Vibe Check Cancelled</Text>

        <Text style={styles.paragraph}>
          The vibe check with <strong>{candidateName}</strong> scheduled for {formattedDate} has been cancelled.
        </Text>

        <Text style={styles.paragraph}>The time slot is now free on your calendar.</Text>
      </BaseTemplate>
    );
  }

  return (
    <BaseTemplate preview={`Your ${camp.name} vibe check has been cancelled`} baseContent={baseContent}>
      <Text style={styles.heading}>Vibe Check Cancelled</Text>

      <Text style={styles.paragraph}>Hi {candidateName},</Text>

      <Text style={styles.paragraph}>
        Your vibe check that was scheduled for <strong>{formattedDate}</strong> has been cancelled.
      </Text>

      {rebookUrl && (
        <>
          <Text style={styles.paragraph}>
            If you&apos;d like to reschedule, you can book a new time using the link below:
          </Text>

          <Link href={rebookUrl} style={styles.button}>
            Schedule New Vibe Check
          </Link>
        </>
      )}

      <Text style={styles.paragraph}>If you have any questions, just reply to this email.</Text>
    </BaseTemplate>
  );
}
