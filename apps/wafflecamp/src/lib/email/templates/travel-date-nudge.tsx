import { Link, Text } from "@react-email/components";

import { renderCmsBody } from "@/lib/email/render-cms-body";
import type { EmailBaseContent, EmailTemplateContent } from "@/lib/storyblok/email-content";
import { interpolateVariables } from "@/lib/storyblok/email-content";

import { BaseTemplate, styles } from "./base-template";

interface TravelDateNudgeProps {
  firstName: string;
  profileUrl: string;
  missingArrival: boolean;
  missingDeparture: boolean;
  /** CMS content — omit or pass null to use hardcoded copy */
  content?: EmailTemplateContent | null;
  baseContent?: EmailBaseContent | null;
}

export function TravelDateNudgeEmail({
  firstName,
  profileUrl,
  missingArrival,
  missingDeparture,
  content,
  baseContent,
}: TravelDateNudgeProps) {
  const both = missingArrival && missingDeparture;
  const dateLabel = both ? "arrival and departure dates" : missingArrival ? "arrival date" : "departure date";
  const vars = { firstName, profileUrl, dateLabel, both: both ? "true" : "false" };

  if (content) {
    return (
      <BaseTemplate
        preview={interpolateVariables(content.previewText || content.subject, vars)}
        baseContent={baseContent}
      >
        <Text style={styles.heading}>{interpolateVariables(content.heading, vars)}</Text>
        {content.body ? renderCmsBody(content.body, vars) : null}
        {content.ctaText && content.ctaUrl && (
          <Link href={interpolateVariables(content.ctaUrl, vars)} style={styles.button}>
            {interpolateVariables(content.ctaText, vars)}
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
    <BaseTemplate
      preview={`Please confirm your ${dateLabel} for Burning Man ${new Date().getFullYear()}`}
      baseContent={baseContent}
    >
      <Text style={styles.heading}>Travel Dates Needed</Text>

      <Text style={styles.paragraph}>Hi {firstName},</Text>

      <Text style={styles.paragraph}>
        We noticed your <strong>{dateLabel}</strong> {both ? "are" : "is"} still marked as unsure. Knowing when everyone
        arrives and departs helps us plan shifts, meals, and logistics for the whole camp.
      </Text>

      <Text style={styles.paragraph}>
        When you have a better idea of your plans, please update your profile so we can count you in.
      </Text>

      <Link href={profileUrl} style={styles.button}>
        Update My Dates
      </Link>

      <Text style={styles.paragraph}>
        If you&apos;re still figuring things out, no worries — just update when you can.
      </Text>
    </BaseTemplate>
  );
}
