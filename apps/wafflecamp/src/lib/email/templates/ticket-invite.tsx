import { Button, Section, Text } from "@react-email/components";

import { BaseTemplate, styles } from "./base-template";

interface TicketInviteEmailProps {
  firstName: string;
  ticketTitle: string;
  signInUrl: string;
}

export function TicketInviteEmail({ firstName, ticketTitle, signInUrl }: TicketInviteEmailProps) {
  return (
    <BaseTemplate preview={`Your ${ticketTitle} ticket is ready — set up your account`}>
      <Text style={styles.heading}>Your Ticket Is Ready</Text>

      <Text style={styles.paragraph}>Hi {firstName},</Text>

      <Text style={styles.paragraph}>
        Someone has purchased a <strong>{ticketTitle}</strong> ticket for you at Waffles & House. Your account has been
        created — click below to sign in and complete your profile.
      </Text>

      <Section style={{ textAlign: "center" as const }}>
        <Button href={signInUrl} style={styles.button}>
          Set Up Your Account
        </Button>
      </Section>

      <Text style={styles.paragraph}>
        This link expires in 1 hour. If it has expired, you can always request a new one at{" "}
        <a href="https://wafflecamp.com" style={{ color: "#4F46E5" }}>
          wafflecamp.com
        </a>{" "}
        using this email address.
      </Text>

      <Text style={styles.paragraph}>See you in the dust,</Text>
    </BaseTemplate>
  );
}
