import { getCampBranding } from "@playa-os/portal-data/config/camp";
import { format } from "date-fns";
import { toZonedTime } from "date-fns-tz";
import { Link, Section, Text } from "react-email";

import type { EmailBaseContent, EmailTemplateContent } from "../email-content";
import { interpolateVariables } from "../email-content";
import { renderEmailBody } from "../render-email-body";
import { BaseTemplate, styles } from "./base-template";

interface InterviewConfirmationProps {
  candidateName: string;
  interviewerName: string;
  startsAt: Date;
  timezone: string;
  meetLink?: string;
  duration: number;
  isInterviewerCopy?: boolean;
  /** CMS content — omit or pass null to use hardcoded copy */
  content?: EmailTemplateContent | null;
  baseContent?: EmailBaseContent | null;
  /** The org's own name, from `organizations.name` (PLA-1101). Without it this falls back to
   * `getCampBranding()`, which reads a process-wide env var — one value for every tenant. */
  campName?: string;
}

function getCandidateDefaults(campName?: string): EmailTemplateContent {
  const camp = { name: campName ?? getCampBranding().name };
  return {
    subject: `Vibe Check Confirmed - ${camp.name}`,
    previewText: `Your ${camp.name} vibe check is confirmed!`,
    heading: "Vibe Check Confirmed!",
    body: "Hi {{candidateName}}, we're looking forward to meeting you!",
    ctaText: "Join Video Call",
    ctaUrl: "{{meetLink}}",
    signOff: "See you soon!",
    signOffName: "",
  };
}

function getInterviewerDefaults(): EmailTemplateContent {
  return {
    subject: "New Vibe Check Scheduled: {{candidateName}}",
    previewText: "Vibe check scheduled with {{candidateName}}",
    heading: "New Vibe Check Scheduled",
    body: "Hi {{interviewerName}}, you have a new vibe check scheduled with {{candidateName}}.",
    ctaText: "Join Google Meet",
    ctaUrl: "{{meetLink}}",
    signOff: "",
    signOffName: "",
  };
}

export function InterviewConfirmationEmail({
  candidateName,
  interviewerName,
  startsAt,
  timezone,
  meetLink,
  duration,
  isInterviewerCopy,
  content,
  baseContent,
  campName,
}: InterviewConfirmationProps) {
  const localTime = toZonedTime(startsAt, timezone);
  const formattedDate = format(localTime, "EEEE, MMMM d, yyyy");
  const formattedTime = format(localTime, "h:mm a");
  const vars: Record<string, string> = {
    candidateName,
    interviewerName,
    interviewDate: formattedDate,
    interviewTime: formattedTime,
    timezone,
    meetLink: meetLink ?? "",
    duration: String(duration),
  };
  const camp = { name: campName ?? getCampBranding().name };
  const c = content ?? (isInterviewerCopy ? getInterviewerDefaults() : getCandidateDefaults(campName));

  if (content) {
    return (
      <BaseTemplate preview={interpolateVariables(c.previewText || c.subject, vars)} baseContent={baseContent}>
        <Text style={styles.heading}>{interpolateVariables(c.heading, vars)}</Text>
        {renderEmailBody(c.body, vars)}
        {c.ctaText && c.ctaUrl && meetLink && (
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
      <BaseTemplate preview={`Vibe check scheduled with ${candidateName}`} baseContent={baseContent}>
        <Text style={styles.heading}>New Vibe Check Scheduled</Text>

        <Text style={styles.paragraph}>Hi {interviewerName},</Text>

        <Text style={styles.paragraph}>
          You have a new vibe check scheduled with <strong>{candidateName}</strong>.
        </Text>

        <Section style={styles.highlight}>
          <Text style={{ ...styles.paragraph, margin: 0, fontWeight: "bold" }}>{formattedDate}</Text>
          <Text style={{ ...styles.paragraph, margin: "4px 0 0" }}>
            {formattedTime} ({timezone}) &bull; {duration} minutes
          </Text>
        </Section>

        {meetLink && (
          <Link href={meetLink} style={styles.button}>
            Join Google Meet
          </Link>
        )}

        <Text style={styles.paragraph}>
          <strong>Reminder:</strong> Review the applicant&apos;s profile before the call. Use the Vibe Check Guide panel
          for the conversation script and red flags to watch for.
        </Text>
      </BaseTemplate>
    );
  }

  return (
    <BaseTemplate preview={`Your ${camp.name} vibe check is confirmed!`} baseContent={baseContent}>
      <Text style={styles.heading}>Vibe Check Confirmed!</Text>

      <Text style={styles.paragraph}>Hi {candidateName},</Text>

      <Text style={styles.paragraph}>
        Awesome news! Your vibe check with {camp.name} is all set. We&apos;re looking forward to meeting you!
      </Text>

      <Section style={styles.highlight}>
        <Text style={{ ...styles.paragraph, margin: 0, fontWeight: "bold" }}>{formattedDate}</Text>
        <Text style={{ ...styles.paragraph, margin: "4px 0 0" }}>
          {formattedTime} ({timezone}) &bull; {duration} minutes
        </Text>
        <Text style={{ ...styles.paragraph, margin: "8px 0 0", fontSize: "14px" }}>with {interviewerName}</Text>
      </Section>

      {meetLink && (
        <Link href={meetLink} style={styles.button}>
          Join Video Call
        </Link>
      )}

      <Text style={styles.paragraph}>
        <strong>What to expect:</strong> This is a casual conversation where we get to know you, explain how our camp
        works, and answer any questions you have. It&apos;s not a job interview — we just want to meet the person behind
        the application!
      </Text>

      <Text style={styles.paragraph}>
        <strong>Pro tip:</strong> Come ready to tell us what excites you about Burning Man and any questions you have
        about camping with us.
      </Text>

      <Text style={styles.paragraph}>
        Need to reschedule? Reply to this email and we&apos;ll help you find a new time.
      </Text>

      <Text style={styles.paragraph}>See you soon!</Text>
    </BaseTemplate>
  );
}
