import { Link, Section, Text } from "@react-email/components";

import { getCampListUrl } from "@/lib/camp-list/config";
import { renderCmsBody } from "@/lib/email/render-cms-body";
import type { EmailBaseContent, EmailTemplateContent } from "@/lib/storyblok/email-content";
import { interpolateVariables } from "@/lib/storyblok/email-content";

import { BaseTemplate, styles } from "./base-template";

interface PaymentConfirmationProps {
  firstName: string;
  amount: number;
  isFullyPaid: boolean;
  portalUrl: string;
  /** CMS content — omit or pass null to use hardcoded copy */
  content?: EmailTemplateContent | null;
  baseContent?: EmailBaseContent | null;
}

const PARTIAL_DEFAULTS: EmailTemplateContent = {
  subject: "Payment received - Waffles & House",
  previewText: "Thank you!",
  heading: "Payment Received",
  body: "Thank you! We've received your payment of {{amount}}. You still have a remaining balance.",
  ctaText: "View Payment Status",
  ctaUrl: "{{portalUrl}}",
  signOff: "See you in the dust,",
  signOffName: "",
};

const FULL_DEFAULTS: EmailTemplateContent = {
  subject: "You're on the roster — Waffles & House",
  previewText: "You're officially on the roster!",
  heading: "You're Officially a Waffle",
  body: "Your payment of {{amount}} has been received and you are now officially on the roster!",
  ctaText: "Go to Member Portal",
  ctaUrl: "{{portalUrl}}",
  signOff: "See you in the dust,",
  signOffName: "",
};

export function PaymentConfirmationEmail({
  firstName,
  amount,
  isFullyPaid,
  portalUrl,
  content,
  baseContent,
}: PaymentConfirmationProps) {
  const formattedAmount = amount.toLocaleString("en-US", {
    style: "currency",
    currency: "USD",
  });
  const vars = { firstName, amount: formattedAmount, portalUrl };
  const c = content ?? (isFullyPaid ? FULL_DEFAULTS : PARTIAL_DEFAULTS);
  const campListUrl = getCampListUrl();

  if (content) {
    return (
      <BaseTemplate preview={interpolateVariables(c.previewText || c.subject, vars)} baseContent={baseContent}>
        <Text style={styles.heading}>{interpolateVariables(c.heading, vars)}</Text>
        {renderCmsBody(c.body, vars)}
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
      <Text style={styles.heading}>{isFullyPaid ? "You're Officially a Waffle" : "Payment Received"}</Text>

      <Text style={styles.paragraph}>Hi {firstName},</Text>

      {isFullyPaid ? (
        <>
          <Text style={styles.paragraph}>
            Your payment of {formattedAmount} has been received and you are now{" "}
            <strong>officially on the roster</strong> for Burning Man {new Date().getFullYear()}! Welcome to the family.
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
              <strong>2. Join the camp chat</strong> — Connect with your fellow Waffles and stay in the loop.
              <br />
              <br />
              <strong>3. Start planning!</strong> — Check out the member portal for packing lists, travel coordination,
              and all the details you need.
              {campListUrl && (
                <>
                  <br />
                  <br />
                  <strong>4. Browse &amp; post on Camp List</strong> — You now have posting access to{" "}
                  <Link href={campListUrl} style={{ color: "#4F46E5" }}>
                    Camp List
                  </Link>
                  , our community classifieds. Find rideshares, gear swaps, and more.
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
            <br />• <strong>WaffOlympics</strong> — Friday afternoon on playa. Participation is mandatory (and a blast).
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

      <Text style={styles.paragraph}>See you in the dust,</Text>
    </BaseTemplate>
  );
}
