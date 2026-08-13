import { getCampBranding } from "@playa-os/portal-data/config/camp";
import { Link, Text } from "react-email";

import type { EmailBaseContent, EmailTemplateContent } from "../email-content";
import { interpolateVariables } from "../email-content";
import { renderEmailBody } from "../render-email-body";
import { BaseTemplate, styles } from "./base-template";

interface DonationThanksProps {
  firstName: string;
  amount: number;
  /** CMS content for heading/body/sign-off; amount and letter link stay code-driven */
  content?: EmailTemplateContent | null;
  baseContent?: EmailBaseContent | null;
  /** Budget contact email, from `camp_settings.budget_email` (PLA-1050). No fallback — unset means the block doesn't render. */
  budgetEmail?: string;
}

export function DonationThanksEmail({ firstName, amount, content, baseContent, budgetEmail }: DonationThanksProps) {
  const camp = getCampBranding();
  const formattedAmount = amount.toLocaleString("en-US", {
    style: "currency",
    currency: "USD",
  });
  const vars = { firstName, amount: formattedAmount };

  if (content) {
    return (
      <BaseTemplate
        preview={interpolateVariables(content.previewText || content.subject, vars)}
        baseContent={baseContent}
      >
        <Text style={styles.heading}>{interpolateVariables(content.heading, vars)}</Text>
        {content.body ? (
          renderEmailBody(content.body, vars)
        ) : (
          <>
            <Text style={styles.paragraph}>Hi {firstName},</Text>
            <Text style={styles.paragraph}>
              On behalf of {camp.name}, we sincerely appreciate your generous donation of {formattedAmount}.
            </Text>
          </>
        )}
        {budgetEmail && (
          <Text style={styles.paragraph}>
            Please reach out to{" "}
            <Link href={`mailto:${budgetEmail}`} style={{ color: "#4F46E5" }}>
              {budgetEmail}
            </Link>{" "}
            if you wish to receive a letter for your records. No goods or services were provided in exchange for this
            donation.
          </Text>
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
    <BaseTemplate preview={`Thank you for your ${formattedAmount} donation to ${camp.name}!`} baseContent={baseContent}>
      <Text style={styles.heading}>Thank You for Your Generous Donation!</Text>
      <Text style={styles.paragraph}>Hi {firstName},</Text>
      <Text style={styles.paragraph}>
        On behalf of {camp.name}, we sincerely appreciate your generous donation of {formattedAmount}.
      </Text>
      <Text style={styles.paragraph}>
        As a 501(c)(3), we can, if you wish, provide you with a letter that serves as an acknowledgment of your
        financial contribution, which directly supports our camp&apos;s infrastructure and helps create an inclusive and
        welcoming community.
      </Text>
      <Text style={styles.paragraph}>
        Your generosity has a meaningful impact, ensuring that we can continue to provide an incredible experience for
        all members. We are truly grateful for your support &mdash; you&apos;re amazing!
      </Text>
      {budgetEmail && (
        <Text style={styles.paragraph}>
          Please reach out to{" "}
          <Link href={`mailto:${budgetEmail}`} style={{ color: "#4F46E5" }}>
            {budgetEmail}
          </Link>{" "}
          if you wish to receive a letter for your records. No goods or services were provided in exchange for this
          donation.
        </Text>
      )}
      <Text style={styles.paragraph}>
        With gratitude,
        <br />
        The {camp.name} Team
      </Text>
    </BaseTemplate>
  );
}
