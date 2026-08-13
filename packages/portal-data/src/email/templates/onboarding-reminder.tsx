import { getCampBranding } from "@playa-os/portal-data/config/camp";
import { Link, Section, Text } from "react-email";

import type { EmailBaseContent, EmailTemplateContent } from "../email-content";
import { interpolateVariables } from "../email-content";
import { renderEmailBody } from "../render-email-body";
import { BaseTemplate, styles } from "./base-template";

interface OnboardingReminderProps {
  firstName: string;
  /** Which items haven't been completed yet */
  pendingItems: Array<{
    title: string;
    description: string;
    actionUrl?: string;
    actionLabel?: string;
  }>;
  /** Days since approval */
  daysSinceApproval: number;
  /** CMS content for heading/intro/sign-off; list stays code-driven */
  content?: EmailTemplateContent | null;
  baseContent?: EmailBaseContent | null;
  /** The org's own name, from `organizations.name` (PLA-1101). Without it this falls back to
   * `getCampBranding()`, which reads a process-wide env var — one value for every tenant. */
  campName?: string;
}

export function OnboardingReminderEmail({
  firstName,
  pendingItems,
  daysSinceApproval: _daysSinceApproval,
  content,
  baseContent,
  campName,
}: OnboardingReminderProps) {
  const hasMultipleItems = pendingItems.length > 1;
  const vars = { firstName, hasMultipleItems: hasMultipleItems ? "true" : "false" };

  if (content) {
    return (
      <BaseTemplate
        preview={interpolateVariables(content.previewText || content.subject, vars)}
        baseContent={baseContent}
      >
        <Text style={styles.heading}>{interpolateVariables(content.heading, vars)}</Text>
        {content.body ? renderEmailBody(content.body, vars) : null}
        {pendingItems.map((item) => (
          <Section key={item.title} style={{ ...styles.highlight, marginTop: 16 }}>
            <Text style={{ ...styles.paragraph, margin: 0, fontWeight: "bold" }}>{item.title}</Text>
            <Text style={{ ...styles.paragraph, marginTop: 8 }}>{item.description}</Text>
            {item.actionUrl && (
              <Link href={item.actionUrl} style={styles.button}>
                {item.actionLabel || "Complete Now"}
              </Link>
            )}
          </Section>
        ))}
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
      preview={`Just a friendly nudge from ${campName ?? getCampBranding().name}`}
      baseContent={baseContent}
    >
      <Text style={styles.heading}>Quick Reminder</Text>

      <Text style={styles.paragraph}>Hi {firstName},</Text>

      <Text style={styles.paragraph}>
        Just a friendly nudge! We noticed you haven&apos;t completed
        {hasMultipleItems ? " a few onboarding items " : " an onboarding step "}
        yet. No worries — we know you&apos;re busy — but we want to make sure you&apos;re all set for camp!
      </Text>

      {pendingItems.map((item) => (
        <Section key={item.title} style={{ ...styles.highlight, marginTop: 16 }}>
          <Text style={{ ...styles.paragraph, margin: 0, fontWeight: "bold" }}>{item.title}</Text>
          <Text style={{ ...styles.paragraph, marginTop: 8 }}>{item.description}</Text>
          {item.actionUrl && (
            <Link href={item.actionUrl} style={styles.button}>
              {item.actionLabel || "Complete Now"}
            </Link>
          )}
        </Section>
      ))}

      <Text style={styles.paragraph}>
        Once you&apos;ve completed these, you&apos;ll be all set! If you have any questions or need help, just reply to
        this email — we&apos;re here for you.
      </Text>

      <Text style={styles.paragraph}>See you on the playa! 🌵</Text>
    </BaseTemplate>
  );
}
