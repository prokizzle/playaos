import { Section, Text } from "@react-email/components";

import { renderCmsBody } from "@/lib/email/render-cms-body";
import type { EmailBaseContent, EmailTemplateContent } from "@/lib/storyblok/email-content";
import { interpolateVariables } from "@/lib/storyblok/email-content";

import { BaseTemplate, styles } from "./base-template";

interface ShiftReminderProps {
  firstName: string;
  shiftType: string;
  shiftDate: string;
  startTime: string;
  endTime: string;
  location?: string;
  /** CMS content — omit or pass null to use hardcoded copy */
  content?: EmailTemplateContent | null;
  baseContent?: EmailBaseContent | null;
}

export function ShiftReminderEmail({
  firstName,
  shiftType,
  shiftDate,
  startTime,
  endTime,
  location,
  content,
  baseContent,
}: ShiftReminderProps) {
  const vars = { firstName, shiftType, shiftDate, startTime, endTime, location: location ?? "" };

  if (content) {
    return (
      <BaseTemplate
        preview={interpolateVariables(content.previewText || content.subject, vars)}
        baseContent={baseContent}
      >
        <Text style={styles.heading}>{interpolateVariables(content.heading, vars)}</Text>
        {content.body ? renderCmsBody(content.body, vars) : null}
        <Section style={styles.highlight}>
          <Text style={{ ...styles.paragraph, margin: 0, fontWeight: "bold" }}>{shiftType}</Text>
          <Text style={{ ...styles.paragraph, margin: "8px 0 0" }}>📅 {shiftDate}</Text>
          <Text style={{ ...styles.paragraph, margin: "4px 0 0" }}>
            ⏰ {startTime} - {endTime}
          </Text>
          {location && <Text style={{ ...styles.paragraph, margin: "4px 0 0" }}>📍 {location}</Text>}
        </Section>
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
    <BaseTemplate preview={`Shift reminder: ${shiftType} tomorrow at ${startTime}`} baseContent={baseContent}>
      <Text style={styles.heading}>Shift Reminder</Text>

      <Text style={styles.paragraph}>Hi {firstName},</Text>

      <Text style={styles.paragraph}>Just a reminder that you have a shift tomorrow!</Text>

      <Section style={styles.highlight}>
        <Text style={{ ...styles.paragraph, margin: 0, fontWeight: "bold" }}>{shiftType}</Text>
        <Text style={{ ...styles.paragraph, margin: "8px 0 0" }}>📅 {shiftDate}</Text>
        <Text style={{ ...styles.paragraph, margin: "4px 0 0" }}>
          ⏰ {startTime} - {endTime}
        </Text>
        {location && <Text style={{ ...styles.paragraph, margin: "4px 0 0" }}>📍 {location}</Text>}
      </Section>

      <Text style={{ ...styles.paragraph, fontWeight: "bold" }}>
        Please arrive five minutes EARLY. If you do not show up to your shift, or show up late, you risk not being able
        to camp with us again in the future.
      </Text>

      <Text style={styles.paragraph}>Show up for your dusty family, and prepare to have a blast!</Text>

      <Text style={styles.paragraph}>Thank you for contributing to the camp! 🧇</Text>
    </BaseTemplate>
  );
}
