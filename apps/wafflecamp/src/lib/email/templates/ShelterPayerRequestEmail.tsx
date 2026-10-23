import { Link, Section, Text } from "@react-email/components";

import { BaseTemplate, styles } from "./base-template";

interface Props {
  payerName: string;
  requesterName: string;
  year: number;
}

export function ShelterPayerRequestEmail({ payerName, requesterName, year }: Props) {
  const portalUrl = `${process.env.NEXT_PUBLIC_APP_URL}/member/onboarding`;

  return (
    <BaseTemplate preview={`${requesterName} wants to join your RV for ${year}`}>
      <Text style={styles.heading}>Someone wants to share your RV</Text>

      <Text style={styles.paragraph}>Hi {payerName},</Text>

      <Text style={styles.paragraph}>
        <strong>{requesterName}</strong> has listed you as their RV payer for Waffles &amp; House {year}. Once you set
        up your shelter in the portal, you can confirm or decline their request.
      </Text>

      <Section style={styles.highlight}>
        <Text style={{ ...styles.paragraph, margin: 0 }}>
          <strong>{requesterName}</strong> wants to join your RV
        </Text>
      </Section>

      <Text style={styles.paragraph}>Head to the portal to set up your shelter and review pending requests.</Text>

      <Link href={portalUrl} style={styles.button}>
        Set Up Your Shelter
      </Link>

      <Text style={styles.paragraph}>See you on the playa,</Text>
    </BaseTemplate>
  );
}
