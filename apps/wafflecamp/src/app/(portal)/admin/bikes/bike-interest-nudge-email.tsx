import { Link, Text } from "@react-email/components";

import { getAppUrl } from "@/lib/app-url";
import { BaseTemplate, styles } from "@/lib/email/templates/base-template";

interface BikeInterestNudgeEmailProps {
  firstName: string;
}

export function BikeInterestNudgeEmail({ firstName }: BikeInterestNudgeEmailProps) {
  const surveyUrl = `${getAppUrl()}/member/bike-interest`;
  return (
    <BaseTemplate preview="Will you want a camp bike?">
      <Text style={styles.heading}>Will you want a camp bike?</Text>

      <Text style={styles.paragraph}>Hey {firstName},</Text>

      <Text style={styles.paragraph}>
        We&apos;re planning the bike fleet for this year. Could you take 10 seconds to tell us whether you&apos;ll want
        a camp bike at the burn?
      </Text>

      <Link href={surveyUrl} style={styles.button}>
        Tell us about bikes
      </Link>

      <Text style={styles.paragraph}>Thanks!</Text>
    </BaseTemplate>
  );
}
