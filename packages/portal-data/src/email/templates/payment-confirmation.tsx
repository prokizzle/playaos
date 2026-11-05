import { getCampBranding } from "@playa-os/portal-data/config/camp";
import { Link, Section, Text } from "react-email";

import type { EmailBaseContent, EmailTemplateContent } from "../email-content";
import { interpolateVariables } from "../email-content";
import { renderEmailBody } from "../render-email-body";
import { BaseTemplate, styles } from "./base-template";

interface PaymentConfirmationProps {
  firstName: string;
  amount: number;
  isFullyPaid: boolean;
  portalUrl: string;
  /** Display name of the event the payment is for (e.g. "Regional Burn"). Taken from the event row — never derived from the clock. */
  eventName: string;
  /** CMS content — omit or pass null to use hardcoded copy */
  content?: EmailTemplateContent | null;
  baseContent?: EmailBaseContent | null;
  /** Community classifieds URL, from `camp_settings.classifieds_url` (PLA-1050). No fallback — unset means the block doesn't render. */
  classifiedsUrl?: string;
}

function getPartialDefaults(): EmailTemplateContent {
  const camp = getCampBranding();
  return {
    subject: `Payment received - ${camp.name}`,
    previewText: "Thank you!",
    heading: "Payment Received",
    body: "Thank you! We've received your payment of {{amount}}. You still have a remaining balance.",
    ctaText: "View Payment Status",
    ctaUrl: "{{portalUrl}}",
    signOff: "See you in the dust! 🌵",
    signOffName: "",
  };
}

function getFullDefaults(): EmailTemplateContent {
  const camp = getCampBranding();
  return {
    subject: `You're on the roster! - ${camp.name}`,
    previewText: "You're officially on the roster!",
    heading: "🎉 You're Officially on the Roster!",
    body: "Your payment of {{amount}} has been received and you are now officially on the roster!",
    ctaText: "Go to Member Portal",
    ctaUrl: "{{portalUrl}}",
    signOff: "See you in the dust! 🌵",
    signOffName: "",
  };
}

export function PaymentConfirmationEmail({
  firstName,
  amount,
  isFullyPaid,
  portalUrl,
  eventName,
  content,
  baseContent,
  classifiedsUrl,
}: PaymentConfirmationProps) {
  const formattedAmount = amount.toLocaleString("en-US", {
    style: "currency",
    currency: "USD",
  });
  const vars = { firstName, amount: formattedAmount, portalUrl, eventName };
  const c = content ?? (isFullyPaid ? getFullDefaults() : getPartialDefaults());

  if (content) {
    return (
      <BaseTemplate preview={interpolateVariables(c.previewText || c.subject, vars)} baseContent={baseContent}>
        <Text style={styles.heading}>{interpolateVariables(c.heading, vars)}</Text>
        {renderEmailBody(c.body, vars)}
        {c.ctaText && c.ctaUrl && (
          <Link href={interpolateVariables(c.ctaUrl, vars)} style={styles.button}>
            {interpolateVariables(c.ctaText, vars)}
          </Link>
        )}
        {c.signOff && (
          <Text style={styles.paragraph}>
            {interpolateVariables(c.signOff, vars)}
            {c.signOffName ? ` ${c.signOffName}` : ""}
          </Text>
        )}
      </BaseTemplate>
    );
  }

  return (
    <BaseTemplate
      preview={`Payment received - ${isFullyPaid ? "You're officially on the roster!" : "Thank you!"}`}
      baseContent={baseContent}
    >
      <Text style={styles.heading}>{isFullyPaid ? "🎉 You're Officially on the Roster!" : "Payment Received"}</Text>

      <Text style={styles.paragraph}>Hi {firstName},</Text>

      {isFullyPaid ? (
        <>
          <Text style={styles.paragraph}>
            Your payment of {formattedAmount} has been received and you are now{" "}
            <strong>officially on the roster</strong> for {eventName}! Welcome to the family.
          </Text>

          <Text style={styles.paragraph}>
            We are so excited to have you join us in the dust. Here&apos;s what happens next:
          </Text>

          <Section style={styles.highlight}>
            <Text style={{ ...styles.paragraph, margin: 0, fontWeight: "bold" }}>Next Steps</Text>
            <Text style={{ ...styles.paragraph, marginTop: 8, marginBottom: 0 }}>
              <strong>1. Complete your documents</strong> — Sign the liability waiver and any other required docs.
              <br />
              <br />
              <strong>2. Join the camp chat</strong> — Connect with your fellow campmates and stay in the loop.
              <br />
              <br />
              <strong>3. Start planning!</strong> — Check out the member portal for packing lists, travel coordination,
              and all the details you need.
              <br />
              <br />
              {classifiedsUrl && (
                <>
                  <strong>4. Browse our community classifieds</strong> — You now have posting access to{" "}
                  <Link href={classifiedsUrl} style={{ color: "#4F46E5" }}>
                    our classifieds board
                  </Link>
                  . Find rideshares, gear swaps, and more.
                </>
              )}
            </Text>
          </Section>

          <Link href={portalUrl} style={styles.button}>
            Go to Member Portal
          </Link>

          <Text style={styles.paragraph}>
            <strong>Mark your calendar:</strong>
            <br />* <strong>Family Photo</strong> — Thursday evening 6:45pm (Dressing up &quot;fancy&quot; is optional,
            but fun!)
            <br />* <strong>&quot;Fancy Dinner&quot;</strong> — Thursday at 7pm (Slip into something &quot;fancy&quot;
            &amp; enjoy the feast)
            <br />• <strong>Camp Events</strong> — Participation in scheduled camp events is mandatory (and epic).
            <br />• <strong>Strike</strong> — Saturday or Sunday (depending on your departure date) is mandatory for all
            campers! All hands on deck to leave no trace!
          </Text>

          <Text style={styles.paragraph}>
            Questions? Reach out to your camp leads or reply to this email. We&apos;re here to help make this the best
            Burn yet.
          </Text>
        </>
      ) : (
        <>
          <Text style={styles.paragraph}>Thank you! We&apos;ve received your payment of {formattedAmount}.</Text>

          <Text style={styles.paragraph}>
            You still have a remaining balance. Once you&apos;re fully paid, you&apos;ll be added to the official roster
            and gain full access to sign up for shifts and join camp activities.
          </Text>

          <Link href={portalUrl} style={styles.button}>
            View Payment Status
          </Link>
        </>
      )}

      <Text style={styles.paragraph}>See you in the dust! 🌵</Text>
    </BaseTemplate>
  );
}
