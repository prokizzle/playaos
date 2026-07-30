import { Section, Text } from "react-email";

import { BaseTemplate, styles } from "./base-template";

/**
 * Internal notification for a public support request (PLA-492).
 *
 * This goes to OUR support inbox, not to a member, so it takes no CMS content override and no
 * base-content branding argument — the recipient is us and the copy never needs to be
 * camp-customised.
 *
 * The requester's address is carried as the message's `replyTo` (see the server action) so a
 * reply goes straight back to them, and it is repeated in the body so it survives forwarding.
 */
export interface SupportRequestEmailProps {
  name: string;
  email: string;
  subject: string;
  message: string;
}

export function SupportRequestEmail({ name, email, subject, message }: SupportRequestEmailProps) {
  return (
    <BaseTemplate preview={`Support request from ${name}`}>
      <Section>
        <Text style={styles.heading}>New support request</Text>
        <Text style={styles.paragraph}>
          <strong>From:</strong> {name} ({email})
        </Text>
        <Text style={styles.paragraph}>
          <strong>Subject:</strong> {subject}
        </Text>
        {/* preLine keeps the reporter's own line breaks — support messages are often numbered
            steps, and collapsing them makes a reproduction harder to read. */}
        <Text style={{ ...styles.paragraph, whiteSpace: "pre-line" }}>{message}</Text>
      </Section>
    </BaseTemplate>
  );
}

export default SupportRequestEmail;
