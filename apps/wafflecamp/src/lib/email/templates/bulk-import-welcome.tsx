import { Button, Section, Text } from "@react-email/components";

import { renderCmsBody } from "@/lib/email/render-cms-body";
import type { EmailBaseContent, EmailTemplateContent } from "@/lib/storyblok/email-content";
import { interpolateVariables } from "@/lib/storyblok/email-content";

import { BaseTemplate, styles } from "./base-template";

interface BulkImportWelcomeEmailProps {
  firstName: string;
  /** CMS content for heading/intro/sign-off; list and CTA stay code-driven */
  content?: EmailTemplateContent | null;
  baseContent?: EmailBaseContent | null;
}

export function BulkImportWelcomeEmail({ firstName, content, baseContent }: BulkImportWelcomeEmailProps) {
  const vars = { firstName };

  if (content) {
    return (
      <BaseTemplate
        preview={interpolateVariables(content.previewText || content.subject, vars)}
        baseContent={baseContent}
      >
        <Text style={styles.heading}>{interpolateVariables(content.heading, vars)}</Text>
        {content.body ? (
          <Section style={{ marginBottom: 16 }}>{renderCmsBody(content.body, vars)}</Section>
        ) : (
          <Text style={styles.paragraph}>Hey {firstName},</Text>
        )}
        <Text style={styles.paragraph}>
          We built a shiny new home base for our camp — your profile, shifts, payments, and everything camp-related
          lives here now.
        </Text>
        <Section style={{ textAlign: "center" as const }}>
          <Button href="https://wafflecamp.com" style={styles.button}>
            Visit wafflecamp.com
          </Button>
        </Section>
        <Text style={styles.paragraph}>Once you&apos;re in, here&apos;s what to do:</Text>
        <ol style={{ paddingLeft: "20px", color: "#333", fontSize: "16px", lineHeight: "1.8" }}>
          <li>Complete your profile</li>
          <li>Choose your camp investment</li>
          <li>Join the WhatsApp group</li>
          <li>Read the Meownual</li>
        </ol>
        {content.signOff ? (
          <Text style={styles.paragraph}>
            {interpolateVariables(content.signOff, vars)}
            {content.signOffName ? ` ${content.signOffName}` : ""}
          </Text>
        ) : (
          <Text style={styles.paragraph}>See you on the playa,</Text>
        )}
      </BaseTemplate>
    );
  }

  return (
    <BaseTemplate preview="Welcome to the New Waffles & House Portal" baseContent={baseContent}>
      <Text style={styles.heading}>Welcome to the New Waffles & House Portal</Text>
      <Text style={styles.paragraph}>Hey {firstName},</Text>
      <Text style={styles.paragraph}>
        We built a shiny new home base for our camp — your profile, shifts, payments, and everything camp-related lives
        here now.
      </Text>
      <Section style={{ textAlign: "center" as const }}>
        <Button href="https://wafflecamp.com" style={styles.button}>
          Visit wafflecamp.com
        </Button>
      </Section>
      <Text style={styles.paragraph}>Once you&apos;re in, here&apos;s what to do:</Text>
      <ol style={{ paddingLeft: "20px", color: "#333", fontSize: "16px", lineHeight: "1.8" }}>
        <li>Complete your profile</li>
        <li>Choose your camp investment</li>
        <li>Join the WhatsApp group</li>
        <li>Read the Meownual</li>
      </ol>
      <Text style={styles.paragraph}>See you on the playa,</Text>
    </BaseTemplate>
  );
}
