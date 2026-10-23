import { Link, Section, Text } from "@react-email/components";

import { BaseTemplate, styles } from "./base-template";

interface Props {
  ownerName: string;
  requesterName: string;
  shelterName: string;
  confirmUrl: string;
}

export function ShelterJoinRequestEmail({ ownerName, requesterName, shelterName, confirmUrl }: Props) {
  return (
    <BaseTemplate preview={`${requesterName} wants to join your shelter at Waffles & House`}>
      <Text style={styles.heading}>Shelter Join Request</Text>

      <Text style={styles.paragraph}>Hi {ownerName},</Text>

      <Text style={styles.paragraph}>
        <strong>{requesterName}</strong> has requested to join your shelter <strong>{shelterName}</strong> at Waffles
        &amp; House.
      </Text>

      <Section style={styles.highlight}>
        <Text style={{ ...styles.paragraph, margin: 0, fontWeight: "bold" }}>Shelter: {shelterName}</Text>
        <Text style={{ ...styles.paragraph, margin: "8px 0 0" }}>Requester: {requesterName}</Text>
      </Section>

      <Text style={styles.paragraph}>Click the button below to review and confirm or decline their request.</Text>

      <Link href={confirmUrl} style={styles.button}>
        Confirm Join Request
      </Link>

      <Text style={styles.paragraph}>
        If you don&apos;t recognize this request or don&apos;t want to add this person to your shelter, you can decline
        on the confirmation page.
      </Text>

      <Text style={styles.paragraph}>See you on the playa,</Text>
    </BaseTemplate>
  );
}
