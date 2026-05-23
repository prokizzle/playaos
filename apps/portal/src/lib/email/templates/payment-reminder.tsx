import { getCampBranding } from "@playa-os/portal-data/config/camp";
import { Link, Section, Text } from "@react-email/components";

import type { EmailBaseContent, EmailTemplateContent } from "@/lib/email/email-content";
import { interpolateVariables } from "@/lib/email/email-content";
import { renderEmailBody } from "@/lib/email/render-email-body";

import { BaseTemplate, styles } from "./base-template";

interface PaymentReminderProps {
  firstName: string;
  amountOwed: number;
  dueDate: string;
  paymentUrl: string;
  content?: EmailTemplateContent | null;
  baseContent?: EmailBaseContent | null;
}

function getDefaults(): EmailTemplateContent {
  const camp = getCampBranding();
  return {
    // biome-ignore lint/suspicious/noTemplateCurlyInString: ${{ }} is Handlebars template syntax, not a JS template literal
    subject: "Payment reminder: ${{amountOwed}} due {{dueDate}}",
    // biome-ignore lint/suspicious/noTemplateCurlyInString: ${{ }} is Handlebars template syntax, not a JS template literal
    previewText: "Payment reminder: ${{amountOwed}} due {{dueDate}}",
    heading: "Payment Reminder",
    body: `Hi {{firstName}},

This is a friendly reminder that your ${camp.name} dues are due.`,
    ctaText: "Pay Now",
    ctaUrl: "{{paymentUrl}}",
    signOff: "See you on the playa! 🌵",
    signOffName: "",
  };
}

export function PaymentReminderEmail({
  firstName,
  amountOwed,
  dueDate,
  paymentUrl,
  content,
  baseContent,
}: PaymentReminderProps) {
  const c = content ?? getDefaults();
  const vars = { firstName, amountOwed: amountOwed.toFixed(2), dueDate, paymentUrl };

  return (
    <BaseTemplate preview={interpolateVariables(c.previewText || c.subject, vars)} baseContent={baseContent}>
      <Text style={styles.heading}>{interpolateVariables(c.heading, vars)}</Text>

      {renderEmailBody(c.body, vars)}

      <Section style={styles.highlight}>
        <Text style={{ ...styles.paragraph, margin: 0, fontWeight: "bold" }}>Amount Due: ${amountOwed.toFixed(2)}</Text>
        <Text style={{ ...styles.paragraph, margin: "8px 0 0" }}>Due Date: {dueDate}</Text>
      </Section>

      {c.ctaUrl && c.ctaText && (
        <Link href={interpolateVariables(c.ctaUrl, vars)} style={styles.button}>
          {c.ctaText}
        </Link>
      )}

      <Text style={styles.paragraph}>
        If you&apos;ve already made a payment, please disregard this email. Payments can take a few days to process.
      </Text>

      <Text style={styles.paragraph}>Questions? Reply to this email and we&apos;ll help you out.</Text>

      {c.signOff && <Text style={styles.paragraph}>{c.signOff}</Text>}
    </BaseTemplate>
  );
}
