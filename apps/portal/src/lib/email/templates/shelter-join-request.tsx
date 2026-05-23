import { Link, Text } from "@react-email/components";

import type { EmailBaseContent } from "@/lib/email/email-content";

import { BaseTemplate, styles } from "./base-template";

interface ShelterJoinRequestEmailProps {
  ownerFirstName: string;
  requesterName: string;
  shelterName: string;
  confirmUrl: string;
  declineUrl: string;
  baseContent?: EmailBaseContent | null;
}

export function ShelterJoinRequestEmail({
  ownerFirstName,
  requesterName,
  shelterName,
  confirmUrl,
  declineUrl,
  baseContent,
}: ShelterJoinRequestEmailProps) {
  return (
    <BaseTemplate preview={`${requesterName} wants to join your shelter`} baseContent={baseContent}>
      <Text style={styles.heading}>Shelter join request</Text>

      <Text style={styles.paragraph}>Hi {ownerFirstName},</Text>

      <Text style={styles.paragraph}>
        <strong>{requesterName}</strong> has requested to join your shelter{" "}
        {shelterName ? <strong>{shelterName}</strong> : "your shelter"}. No login required — just click a button below.
      </Text>

      <Link href={confirmUrl} style={{ ...styles.button, backgroundColor: "#16a34a" }}>
        ✓ Confirm — let them join
      </Link>

      <Link
        href={declineUrl}
        style={{
          ...styles.button,
          backgroundColor: "#dc2626",
          marginTop: "8px",
        }}
      >
        ✗ Decline this request
      </Link>

      <Text style={{ ...styles.paragraph, fontSize: "13px", color: "#8898aa", marginTop: "24px" }}>
        If you don&apos;t recognize this person or didn&apos;t expect this request, you can safely decline. If you have
        questions, reply to this email.
      </Text>
    </BaseTemplate>
  );
}

export default ShelterJoinRequestEmail;
