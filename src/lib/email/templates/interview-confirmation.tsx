import { getCampBranding } from "@playa-os/portal-data/config/camp";
import { Link, Section, Text } from "@react-email/components";
import { format } from "date-fns";
import { toZonedTime } from "date-fns-tz";

import type { EmailBaseContent, EmailTemplateContent } from "@/lib/email/email-content";
import { interpolateVariables } from "@/lib/email/email-content";
import { renderEmailBody } from "@/lib/email/render-email-body";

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
}

function getCandidateDefaults(): EmailTemplateContent {
  const camp = getCampBranding();
  return {
    subject: `Interview Confirmed - ${camp.name}`,
    previewText: `Your ${camp.name} interview is confirmed!`,
    heading: "Interview Confirmed!",
    body: "Hi {{candidateName}}, we're looking forward to meeting you!",
    ctaText: "Join Video Call",
    ctaUrl: "{{meetLink}}",
    signOff: "See you soon!",
    signOffName: "",
  };
}

function getInterviewerDefaults(): EmailTemplateContent {
  return {
    subject: "New Interview Scheduled: {{candidateName}}",
    previewText: "Interview scheduled with {{candidateName}}",
    heading: "New Interview Scheduled",
    body: "Hi {{interviewerName}}, you have a new interview scheduled with {{candidateName}}.",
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
  const camp = getCampBranding();
  const c = content ?? (isInterviewerCopy ? getInterviewerDefaults() : getCandidateDefaults());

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
      <BaseTemplate preview={`Interview scheduled with ${candidateName}`} baseContent={baseContent}>
        <Text style={styles.heading}>New Interview Scheduled</Text>

        <Text style={styles.paragraph}>Hi {interviewerName},</Text>

        <Text style={styles.paragraph}>
          You have a new interview scheduled with <strong>{candidateName}</strong>.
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
          <strong>Reminder:</strong> Review the applicant&apos;s profile before the call. Use the Interview Guide panel
          for the conversation script and red flags to watch for.
        </Text>
      </BaseTemplate>
    );
  }

  return (
    <BaseTemplate preview={`Your ${camp.name} interview is confirmed!`} baseContent={baseContent}>
      <Text style={styles.heading}>Interview Confirmed!</Text>

      <Text style={styles.paragraph}>Hi {candidateName},</Text>

      <Text style={styles.paragraph}>
        Awesome news! Your interview with {camp.name} is all set. We&apos;re looking forward to meeting you!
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
