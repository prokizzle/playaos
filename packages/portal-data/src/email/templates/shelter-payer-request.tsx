import { Text } from "react-email";

import { BaseTemplate, styles } from "./base-template";

export function ShelterPayerRequestEmail({
  payerName,
  requesterName,
  year,
}: {
  payerName: string;
  requesterName: string;
  year: number;
}) {
  return (
    <BaseTemplate preview={`${requesterName} wants to join your RV`}>
      <Text style={styles.heading}>Shelter request for {year}</Text>
      <Text style={styles.paragraph}>Hi {payerName},</Text>
      <Text style={styles.paragraph}>
        {requesterName} selected you as their RV payer. Sign in to your camp portal and register your shelter to review
        their request.
      </Text>
    </BaseTemplate>
  );
}
